import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  after,
  before,
  beforeEach,
  describe,
  it,
  type TestContext,
} from "node:test";
import { inspect } from "node:util";
import {
  type ActorTx,
  createRecord,
  removeRecord,
  type Site,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type ImportedInviteResult,
  type ImportField,
  type ImportKind,
  type ImportOrigin,
  type ImportPeopleChoice,
  type ImportPreview,
  type ImportReport,
  type ImportUndo,
  parseAgentWithKey,
  parseImportedPeople,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
  type Role,
} from "@hum/session";
import type { PersonMention } from "../src/import-people.ts";
import { plannedPerson, readPeople } from "../src/import-people-plan.ts";
import {
  peopleAt,
  personIds,
  storeReviewedPeople,
} from "../src/import-person-store.ts";
import { type PlanSource, planImportSet } from "../src/import-plan.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

// #1483: people in the guided import, through its routes, against real PostgreSQL.

type Headers = Record<string, string>;
type Sent = Record<string, unknown>;
type Answered = { status: number; body: unknown };

const HEADS: Partial<Record<string, ImportField>> = {
  Name: "name",
  Email: "email",
  Rate: "rate",
  "Full name": "name",
  "Hourly rate": "rate",
  Under: "parent",
  At: "location",
  Unit: "stock_unit",
  Store: "storeroom",
  Bin: "bin",
  Quantity: "quantity",
  Cost: "unit_cost",
};
const WORKBOOK = readFileSync(
  new URL("./import-fixtures/plant-review.xlsx", import.meta.url),
);
const at = (source: string, row: number): ImportOrigin => ({ source, row });

const mapping = (kind: ImportKind, heads: readonly string[]) => {
  const fields: Record<ImportKind, readonly ImportField[]> = {
    person: ["name", "email", "rate"],
    location: ["name", "parent"],
    asset: ["name", "parent", "location"],
    part: ["name", "stock_unit", "storeroom", "bin", "quantity", "unit_cost"],
    meter: [],
    pm: [],
    work_order: ["name"],
  };
  return {
    kind,
    columns: heads.map((head) => {
      const field = HEADS[head];
      return field && fields[kind].includes(field) ? field : null;
    }),
    identify: kind === "person" ? null : heads.indexOf("ID"),
  };
};

/** One CSV as one kind, or as each kind its Kind column says. */
function file(name: string, csv: string, kind: ImportKind | null = "person") {
  const [heads = [], ...rows] = csv
    .trim()
    .split("\n")
    .map((line) => line.split(","));
  const kinds = kind
    ? [kind]
    : ([...new Set(rows.map((r) => r[0]))] as ImportKind[]);
  return {
    file_name: name,
    file: Buffer.from(csv).toString("base64"),
    sources: [
      {
        sheet: null,
        header_row: 1,
        ...(kind === "part" ? { continues: null } : {}),
        mappings: kinds.map((k) => mapping(k, heads)),
        ...(kind === null && {
          split: {
            column: 0,
            choices: kinds.map((k) => ({ value: k, kind: k })),
          },
        }),
      },
    ],
  };
}
type File = ReturnType<typeof file>;

/** The same files with the Admin's decision about their people. */
function decided(
  files: File[],
  merges: ImportPeopleChoice["merges"] = [],
  confirmed = true,
) {
  let given = false;
  return {
    files: files.map((f) => ({
      ...f,
      sources: f.sources.map((source) => {
        if (given || !source.mappings.some((m) => m.kind === "person"))
          return source;
        given = true;
        return { ...source, people: { confirmed, merges } };
      }),
    })),
  };
}

const errorOf = ({ body }: Answered) => (body as Sent).error;
const told = ({ outcomes }: ImportPreview | ImportReport) =>
  outcomes.map((o) => [o.kind, o.name, o.reason?.code ?? o.result]);

describe("people in the guided import (#1483)", () => {
  let h: SyncHarness;
  let importer: string;
  let ada: Headers;
  let site: Site;

  before(async () => {
    h = await startSyncHarness();
  });
  after(() => h.close());
  let people = 0;
  beforeEach(async () => {
    importer = await h.person(`Importer ${++people}`);
    site = await h.createSite(`Plant ${people}`, [importer], ["Admin"]);
    ada = h.bearer((await h.signIn(importer)).token);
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
  const imports = (id = "", s = site.id) =>
    `/sites/${s}/imports${id && `/${id}`}`;
  async function preview(send: Sent, s = site.id) {
    const res = await call("POST", imports("preview", s), send);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseImportPreview(res.body);
  }
  const run = (
    send: Sent,
    digest: string,
    { id = randomUUID() as string, who = ada, s = site.id } = {},
  ) => call("POST", imports("", s), { ...send, id, digest }, who);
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
  const waiting = async (s = site.id) =>
    parseImportedPeople(
      (await call("GET", `/people?site=${s}&include=not_invited`)).body,
    );
  async function invite(
    chosen: readonly { id: string; email: string | null }[],
    roles: readonly Role[] = ["Technician"],
    who = ada,
  ) {
    const res = await call(
      "POST",
      `/sites/${site.id}/people/invite`,
      {
        site_id: site.id,
        roles,
        people: chosen.map(({ id, email }) => ({ id, email })),
      },
      who,
    );
    return res.status === 200
      ? (res.body as { results: ImportedInviteResult[] }).results.map(
          (r) => r.status,
        )
      : res.status;
  }
  const one = async (sql: string, ...params: unknown[]) =>
    (await h.pool.query(sql, params)).rows;
  /** A digest of every table, so nothing can change unseen. */
  async function everything() {
    const tables = await one(
      "SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname = 'public'",
    );
    const rows = await one(
      tables
        .map(
          ({ name }) =>
            `SELECT '${name}' AS name, md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS digest FROM ${name} t`,
        )
        .join(" UNION ALL "),
    );
    return Object.fromEntries(rows.map(({ name, digest }) => [name, digest]));
  }
  /** Every row about these people, their history included. */
  const about = (ids: readonly string[]) =>
    Promise.all(
      [
        "SELECT * FROM person WHERE id::text = ANY($1) ORDER BY id",
        "SELECT * FROM login WHERE person_id::text = ANY($1) ORDER BY id",
        "SELECT * FROM import_person WHERE id::text = ANY($1) ORDER BY id",
        "SELECT * FROM site_member WHERE person_id = ANY($1) ORDER BY id",
        "SELECT * FROM labour_rate WHERE person_id::text = ANY($1) ORDER BY id",
        `SELECT * FROM audit_entry WHERE record_id::text = ANY($1)
           OR record_id IN (SELECT id FROM login WHERE person_id::text = ANY($1))
           OR record_id IN (SELECT id FROM site_member WHERE person_id = ANY($1))
         ORDER BY id`,
      ].map((sql) => one(sql, ids)),
    );
  const idOf = (report: ImportReport, name: string) => {
    const id = report.outcomes.find((o) => o.name === name)?.record_id;
    assert.ok(id, name);
    return id;
  };

  it("brings in people from a CSV, a workbook and a mixed sheet, once each, with every origin", async () => {
    const sheet = "plant-review.xlsx › People";
    const crew = file(
      "crew.csv",
      "Name,Email,Rate\nMoss,moss1@example.test,31.50\nSage,,0\nSaige,sage1@example.test,\nBad,nope,12\n",
    );
    const book = {
      file_name: "plant-review.xlsx",
      file: WORKBOOK.toString("base64"),
      sources: [
        {
          sheet: "People",
          header_row: 1,
          mappings: [
            mapping("person", ["Full name", "Email", "Phone", "Hourly rate"]),
          ],
        },
      ],
    } as unknown as File;
    const mixed = file(
      "mixed.csv",
      "Kind,ID,Name,Email,Rate,Under,At,Unit\nlocation,L1,Shed,,,,,\nasset,A1,Mill,,,,L1,\npart,P1,Belt,,,,,each\nperson,,Moss B,MOSS1@example.test,,,,\nperson,,Rush,,9,,,\n",
      null,
    );
    const files = [crew, book, mixed];
    const first = await preview(decided(files, [], false));
    assert.deepEqual(told(first), [
      ["location", "Shed", "new"],
      ["asset", "Mill", "new"],
      ["part", "Belt", "new"],
      ["person", "Moss", "new"],
      ["person", "Sage", "new"],
      ["person", "Saige", "new"],
      ["person", "Bad", "email_invalid"],
      ["person", "Rush", "new"],
      ["person", "Vexa Quillbeam", "new"],
      ["person", "Vexah Quillbeam", "new"],
    ]);
    const send = decided(files, [
      { keep: at("crew.csv", 4), other: at("crew.csv", 3) },
      { keep: at(sheet, 2), other: at(sheet, 3) },
    ]);
    const report = await load(send);
    assert.deepEqual(report.counts, {
      new: 7,
      no_change: 0,
      refreshed: 0,
      skipped: 0,
      left_out: 0,
      error: 1,
    });
    assert.deepEqual(
      report.outcomes.filter((o) => o.kind === "person").map((o) => o.origins),
      [
        [at("crew.csv", 2), at("mixed.csv", 5)],
        [at("crew.csv", 3), at("crew.csv", 4)],
        [at("crew.csv", 5)],
        [at("mixed.csv", 6)],
        [at(sheet, 2), at(sheet, 3)],
      ],
    );
    const stored = await one(
      `SELECT p.name, i.email, i.rate, p.company_role, l.id AS login, m.id AS member
       FROM import_person i JOIN person p USING (id) LEFT JOIN login l ON l.person_id = p.id
       LEFT JOIN site_member m ON m.person_id = p.id::text
       WHERE i.batch_id = $1 ORDER BY p.name`,
      report.id,
    );
    const nobody = { company_role: null, login: null, member: null };
    assert.deepEqual(stored, [
      { name: "Moss", email: "moss1@example.test", rate: "31.50", ...nobody },
      { name: "Rush", email: null, rate: "9.00", ...nobody },
      { name: "Saige", email: "sage1@example.test", rate: "0.00", ...nobody },
      {
        name: "Vexa Quillbeam",
        email: "vexa@example.invalid",
        rate: "37.25",
        ...nobody,
      },
    ]);
    assert.deepEqual(
      (await waiting()).map((p) => [p.name, p.import_number]),
      [
        ["Moss", 1],
        ["Rush", 1],
        ["Saige", 1],
        ["Vexa Quillbeam", 1],
      ],
    );
    // The file a person came from is the source of their history.
    assert.deepEqual(
      await one(
        `SELECT p.name, e.source_name FROM audit_entry e JOIN person p ON p.id = e.record_id
         WHERE e.table_name = 'person' AND e.source_id = $1 ORDER BY 1`,
        report.id,
      ),
      [
        { name: "Moss", source_name: "crew.csv" },
        { name: "Rush", source_name: "mixed.csv" },
        { name: "Saige", source_name: "crew.csv" },
        { name: "Vexa Quillbeam", source_name: sheet },
      ],
    );
  });

  it("gives the same records, people and stock whichever order the files are in", async () => {
    const already = await h.person(`Asha ${people}`);
    await withActor(h.pool, h.admin, async (tx) => {
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: already,
        roles: ["Technician"],
      });
      const room = await createRecord(tx, "storeroom", {
        site_id: site.id,
        name: "Main store",
      });
      await createRecord(tx, "storeroom_bin", {
        site_id: site.id,
        storeroom_id: room.id,
        name: "A-01",
      });
    });
    const files = [
      file("places.csv", "ID,Name,Under\nL1,Shed,\nL2,Bay,L1\n", "location"),
      file(
        "machines.csv",
        "ID,Name,At,Under\nA1,Mill,L2,\nA2,Pump,,A1\nA3,Fan,Nowhere,\n",
        "asset",
      ),
      file(
        "parts.csv",
        "ID,Name,Unit,Store,Bin,Quantity,Cost\nP1,Belt,each,Main store,A-01,8,2.50\nP2,Seal,each,Main store,A-01,4,0\nP3,Ring,each,Main store,A-01,6,\n",
        "part",
      ),
      file(
        "crew.csv",
        `Name,Email,Rate\nMoss B,moss12@example.test,\nIvy,,0\nAsha ${people},,40\nThorn,nope,\n`,
      ),
      file(
        "agency.csv",
        "Name,Email,Rate\nMoss,MOSS12@example.test,31.50\nMoss B,,\n",
      ),
    ];
    const byText = <T>(rows: T[]) => rows.map((r) => JSON.stringify(r)).sort();
    const theirs = await about([already, importer]);

    /** What one order brought in, by name: ids, codes and times are new each time. */
    async function outcome(order: File[]) {
      const send = decided(order);
      const seen = await preview(send);
      const report = await load(send);
      const stored = await Promise.all(
        [
          `SELECT p.name, i.email, i.rate FROM import_person i JOIN person p USING (id) WHERE i.batch_id = $1`,
          `SELECT p.name, p.stock_unit, o.quantity, o.unit_cost, o.total_value, b.on_hand, c.stock_value, c.average_cost
           FROM import_batch_row r JOIN part p ON p.id = r.record_id JOIN part_opening_balance o ON o.part_id = p.id
           JOIN part_bin b ON b.part_id = p.id JOIN part_site_cost c ON c.part_id = p.id WHERE r.batch_id = $1`,
          `SELECT a.name, l.name AS location, u.name AS parent FROM import_batch_row r JOIN asset a ON a.id = r.record_id
           LEFT JOIN location l ON l.id = a.location_id LEFT JOIN asset u ON u.id = a.parent_id WHERE r.batch_id = $1`,
          `SELECT l.name, u.name AS parent FROM import_batch_row r JOIN location l ON l.id = r.record_id
           LEFT JOIN location u ON u.id = l.parent_id WHERE r.batch_id = $1`,
        ].map((sql) => one(sql, report.id)),
      );
      return {
        report,
        same: {
          counts: seen.counts,
          reported: report.counts,
          preview: byText(seen.outcomes),
          report: byText(
            report.outcomes.map(({ record_id, code, ...rest }) => ({
              ...rest,
              stored: record_id !== null,
            })),
          ),
          stored: stored.map(byText),
        },
      };
    }

    const first = await outcome(files);
    assert.deepEqual(first.same.counts, {
      new: 8,
      no_change: 1,
      refreshed: 0,
      skipped: 0,
      left_out: 0,
      error: 3,
    });
    assert.deepEqual(first.same.stored[0], [
      '{"name":"Ivy","email":null,"rate":"0.00"}',
      '{"name":"Moss","email":"moss12@example.test","rate":"31.50"}',
    ]);
    assert.equal(first.same.stored[1]?.length, 2);
    const undone = await sendUndo(first.report.id, await look(first.report.id));
    assert.equal(undone.status, 200, JSON.stringify(undone.body));

    const second = await outcome([...files].reverse());
    assert.deepEqual(second.same, first.same);

    const moss = (await waiting()).find((p) => p.name === "Moss");
    assert.ok(moss);
    assert.deepEqual(await invite([moss]), ["invited"]);
    const kept = await about([moss.id]);
    const again = await sendUndo(
      second.report.id,
      await look(second.report.id),
    );
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.deepEqual(
      parseImportReport(again.body).kept.map((k) => [k.name, k.reason]),
      [["Moss", "invited"]],
    );
    assert.deepEqual(await about([moss.id]), kept);
    assert.deepEqual(await about([already, importer]), theirs);
    assert.deepEqual(
      await one(
        `SELECT (SELECT count(*)::int FROM part WHERE id = r.record_id AND deleted_at IS NULL) AS parts
         FROM import_batch_row r WHERE batch_id = $1 AND kind = 'part' AND record_id IS NOT NULL`,
        second.report.id,
      ),
      [{ parts: 0 }, { parts: 0 }],
    );
  });

  it("keeps emails and rates out of everything but the pending record and an error's own cells", async () => {
    const report = await load(
      decided([
        file(
          "crew.csv",
          "Name,Email,Rate\nFlax,flax@example.test,77.31\nBroom,broom.example,78.32\n,elsewhere@example.test,\n",
        ),
      ]),
    );
    const secret = /flax@|elsewhere@|broom\.example|77\.31|78\.32/;
    for (const [table, sql] of [
      ["batch", "SELECT * FROM import_batch WHERE id = $1"],
      [
        "row",
        `SELECT id, rows, origins, source_id, name, result, reason, parent, location, record_id
         FROM import_batch_row WHERE batch_id = $1`,
      ],
      ["audit", "SELECT * FROM audit_entry WHERE source_id = $1"],
      [
        "event",
        `SELECT * FROM hum_event WHERE record_id IN (SELECT id FROM import_person WHERE batch_id = $1)`,
      ],
    ] as const)
      assert.doesNotMatch(
        JSON.stringify(await one(sql, report.id)),
        secret,
        table,
      );
    const shown = report.outcomes.map(({ cells, ...rest }) => rest);
    assert.doesNotMatch(JSON.stringify(shown), secret);
    assert.deepEqual(
      report.outcomes.map((o) => o.cells),
      [
        null,
        [["Broom", "broom.example", "78.32"]],
        [["", "elsewhere@example.test", ""]],
      ],
    );
    const listed = await call("GET", imports());
    assert.doesNotMatch(JSON.stringify(listed.body), secret);
    const trail = await call("GET", `/sites/${site.id}/audit`);
    assert.equal(trail.status, 200);
    assert.doesNotMatch(JSON.stringify(trail.body), secret);
  });

  it("holds the run until people are confirmed, and refuses a decision no preview offered", async () => {
    const files = [
      file(
        "crew.csv",
        "Name,Email\nSage,one2@example.test\nSaige,two2@example.test\nSayge,\n",
      ),
    ];
    const before = await everything();
    for (const send of [{ files }, decided(files, [], false)]) {
      const res = await run(send, (await preview(send)).digest);
      assert.deepEqual([res.status, errorOf(res)], [400, "bad_request"]);
    }
    const [crew] = files;
    assert.ok(crew);
    const [source] = crew.sources;
    const pair = (a: ImportOrigin, b: ImportOrigin) => [{ keep: a, other: b }];
    const withSource = (more: Sent) => ({
      files: [{ ...crew, sources: [{ ...source, ...more }] }],
    });
    const person = mapping("person", ["Name", "Email"]);
    for (const send of [
      decided(files, pair(at("crew.csv", 2), at("crew.csv", 3))),
      decided(files, pair(at("crew.csv", 2), at("crew.csv", 2))),
      decided(files, pair(at("crew.csv", 2), at("crew.csv", 9))),
      decided(files, pair(at("crew.csv", 2), at("other.csv", 4))),
      withSource({ people: { confirmed: "yes", merges: [] } }),
      withSource({ people: { confirmed: true, merges: [], email: "x" } }),
      withSource({ mappings: [{ ...person, identify: 0 }] }),
      withSource({
        mappings: [{ ...person, rules: [{ column: 1, matches: [] }] }],
      }),
      {
        ...decided([file("a.csv", "ID,Name\n1,Shed\n", "location")]),
        people: { confirmed: true, merges: [] },
      },
      { file_name: "crew.csv", file: crew.file, mapping: person },
    ]) {
      const res = await call("POST", imports("preview"), send);
      assert.equal(res.status, 400, JSON.stringify(send).slice(0, 300));
    }
    assert.deepEqual(await everything(), before);
  });

  it("changes nothing about people already in Hum, in a people-only and a mixed import", async () => {
    const lena = await h.person(`Lena ${people}`);
    const email = `lena.${people}@example.test`;
    await withActor(h.pool, h.admin, async (tx) => {
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: lena,
        roles: ["Technician"],
      });
      await setAuditContext(tx, { role: { role: "Admin", company: true } });
      await tx.client.query(
        `INSERT INTO labour_rate (site_id, kind, person_id, rate, effective_from)
         VALUES ($1, 'person', $2, 20, (clock_timestamp() AT TIME ZONE $3)::date)`,
        [site.id, lena, site.time_zone],
      );
    });
    const early = await load(
      decided([
        file("old.csv", "Name,Email,Rate\nReed,reed3@example.test,8\n"),
      ]),
    );
    const known = [lena, idOf(early, "Reed"), h.admin, importer];
    const before = await about(known);
    const again = decided([
      file(
        "crew.csv",
        `Name,Email,Rate\nLena X,${email},99\nReed,,45\nAda Admin,ada@example.test,50\nMint,mint3@example.test,5\n`,
      ),
      file("places.csv", "ID,Name\nL9,Hall\n", "location"),
    ]);
    const report = await load(again);
    assert.deepEqual(told(report), [
      ["location", "Hall", "new"],
      ["person", "Lena X", "no_change"],
      ["person", "Reed", "no_change"],
      ["person", "Ada Admin", "no_change"],
      ["person", "Mint", "new"],
    ]);
    assert.deepEqual(
      report.outcomes.slice(1, 4).map((o) => o.record_id),
      [lena, idOf(early, "Reed"), h.admin],
    );
    assert.deepEqual(await about(known), before);

    const continued = {
      files: again.files.map((f) =>
        f.file_name === "places.csv"
          ? {
              ...f,
              sources: f.sources.map((source) => ({
                ...source,
                continues: report.id,
                continues_file: f.file_name,
              })),
            }
          : f,
      ),
    };
    const repeat = await preview(continued);
    assert.equal(repeat.counts.new, 0);
    const none = await run(continued, repeat.digest);
    assert.deepEqual([none.status, errorOf(none)], [409, "nothing_new"]);
    assert.deepEqual(await about(known), before);
    // Undoing it leaves everyone it only matched.
    const undone = await sendUndo(report.id, await look(report.id));
    assert.equal(undone.status, 200, JSON.stringify(undone.body));
    assert.deepEqual(await about(known), before);
    assert.deepEqual(parseImportReport(undone.body).kept, []);
    assert.deepEqual(
      (await waiting()).map((p) => p.name),
      ["Reed"],
    );
  });

  it("refuses an email held out of the Admin's sight without saying who or where", async () => {
    const hidden = await h.createSite("Far", []);
    await h.person(`Hidden ${people}`);
    const email = `hidden.${people}@example.test`;
    const seen = await preview(
      decided([file("crew.csv", `Name,Email\nMint,${email}\nIvy,\n`)]),
    );
    assert.deepEqual(seen.outcomes[0]?.reason, { code: "email_unavailable" });
    assert.doesNotMatch(
      JSON.stringify(seen),
      new RegExp(`Hidden|${hidden.id}|Far`),
    );
  });

  it("answers a repeated request with the same report, and a changed one with a refusal", async () => {
    const send = decided([
      file("crew.csv", "Name,Email\nPine,pine4@example.test\n"),
    ]);
    const { digest } = await preview(send);
    const id = randomUUID();
    const both = await Promise.all([
      run(send, digest, { id }),
      run(send, digest, { id }),
    ]);
    assert.deepEqual(
      both.map((r) => r.status),
      [201, 201],
    );
    assert.deepEqual(both[0]?.body, both[1]?.body);
    const other = decided([file("crew.csv", "Name,Email\nPyne,\n")]);
    const taken = await run(other, (await preview(other)).digest, { id });
    assert.deepEqual([taken.status, errorOf(taken)], [409, "id_taken"]);
    assert.equal((await waiting()).length, 1);

    const twice = await Promise.all([
      run(other, (await preview(other)).digest),
      run(other, (await preview(other)).digest),
    ]);
    assert.deepEqual(twice.map((r) => r.status).sort(), [201, 409]);
    assert.equal((await waiting()).length, 2);
  });

  it("puts everything back when the batch fails at its last step", async () => {
    const send = decided([
      file("crew.csv", "Name,Email,Rate\nPeat,peat5@example.test,4\n"),
      file(
        "mixed.csv",
        "Kind,ID,Name,At,Unit\nlocation,L1,Shed,,\nasset,A1,Mill,L1,\npart,P1,Belt,,each\n",
        null,
      ),
    ]);
    const { digest, counts } = await preview(send);
    assert.equal(counts.new, 4);
    await h.pool.query(`
      CREATE FUNCTION test_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF (SELECT count(*) FROM import_person WHERE batch_id = NEW.batch_id) = 1
           AND EXISTS (SELECT 1 FROM part WHERE site_id = NEW.site_id)
        THEN RAISE EXCEPTION 'failed at the end'; END IF;
        RETURN NEW; END $$;
      CREATE TRIGGER test_fail BEFORE INSERT ON import_batch_row
        FOR EACH ROW EXECUTE FUNCTION test_fail()`);
    const before = await everything();
    try {
      const failed = await run(send, digest).catch(() => ({ status: 500 }));
      assert.equal(failed.status, 500);
      assert.deepEqual(await everything(), before);
    } finally {
      await h.pool.query(
        "DROP TRIGGER test_fail ON import_batch_row; DROP FUNCTION test_fail()",
      );
    }
    assert.equal((await run(send, digest)).status, 201);
  });

  it("shows the new preview when a person moved since, and writes nothing", async () => {
    const claimed = `claimed.${people}@example.test`;
    const send = decided([
      file("crew.csv", `Name,Email\nClay,${claimed}\nDill ${people},\n`),
    ]);
    const { digest } = await preview(send);
    await h.person(`Claimed ${people}`);
    const afterClaim = await everything();
    const first = await run(send, digest);
    assert.deepEqual([first.status, errorOf(first)], [409, "preview_changed"]);
    const now = parseImportPreview((first.body as Sent).preview);
    assert.equal(now.outcomes[0]?.reason?.code, "email_unavailable");
    assert.deepEqual(await everything(), afterClaim);

    // Someone at the site is now called the same as a name-only row.
    await withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "person", importer, { name: `Dill ${people}` }),
    );
    const second = await run(send, now.digest);
    assert.equal(errorOf(second), "preview_changed");
    const again = parseImportPreview((second.body as Sent).preview);
    assert.equal(again.outcomes[1]?.result, "no_change");
    assert.equal((await waiting()).length, 0);
  });

  it("goes on as reviewed when a person was invited since, and leaves their access alone", async () => {
    await load(
      decided([
        file("a.csv", `Name,Email\nFennel,fennel.${people}@example.test\n`),
      ]),
    );
    const again = decided([
      file(
        "b.csv",
        `Name,Email\nFennel,fennel.${people}@example.test\nGorse,\n`,
      ),
    ]);
    const { digest } = await preview(again);
    const [fennel] = await waiting();
    assert.ok(fennel);
    await invite([fennel]);
    const access = () =>
      one(
        `SELECT (SELECT json_agg(l) FROM login l WHERE person_id = $1::uuid) AS login,
           (SELECT json_agg(m) FROM site_member m WHERE person_id = $1::uuid::text) AS member,
           (SELECT count(*) FROM audit_entry WHERE record_id = $1::uuid) AS changes`,
        fennel.id,
      );
    const before = await access();
    const sent = await run(again, digest);
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    assert.deepEqual(
      parseImportReport(sent.body).outcomes.map((o) => [o.name, o.result]),
      [
        ["Fennel", "no_change"],
        ["Gorse", "new"],
      ],
    );
    assert.deepEqual(await access(), before);
  });

  it("saves no choices whose layout holds an email, and imports nothing with them", async () => {
    const send = decided([
      file("crew.csv", "Name,Email,lead@example.test\nHeath,,\n"),
    ]);
    const { digest } = await preview(send);
    const before = await everything();
    const sent = await call("POST", imports(), {
      ...send,
      id: randomUUID(),
      digest,
      save: [{ name: "Crew", sources: ["crew.csv"], update: null }],
    });
    assert.deepEqual([sent.status, errorOf(sent)], [400, "bad_request"]);
    assert.deepEqual(await everything(), before);
  });

  it("goes by today's role and site for a run, an invite and an undo", async () => {
    const send = decided([
      file("crew.csv", "Name,Email\nFinch,finch6@example.test\n"),
    ]);
    const report = await load(send);
    const [finch] = await waiting();
    const undo = await look(report.id);
    assert.ok(finch);
    const next = decided([file("b.csv", "Name\nWren\n")]);
    const { digest } = await preview(next);
    const [member] = await one(
      "SELECT id FROM site_member WHERE site_id = $1 AND person_id = $2 AND deleted_at IS NULL",
      site.id,
      importer,
    );
    const setRoles = (roles: Role[]) =>
      withActor(h.pool, h.admin, (tx) =>
        updateRecord(tx, "site_member", member.id, { roles }),
      );
    await setRoles(["Manager"]);
    const before = await everything();
    assert.equal((await run(next, digest)).status, 403);
    assert.equal(await invite([finch], ["Admin"]), 403);
    assert.equal((await sendUndo(report.id, undo)).status, 403);
    assert.deepEqual(await everything(), before);
    await withActor(h.pool, h.admin, (tx) =>
      removeRecord(tx, "site_member", member.id),
    );
    const outside = await everything();
    assert.equal((await run(next, digest)).status, 404);
    assert.equal(await invite([finch]), 404);
    assert.equal((await sendUndo(report.id, undo)).status, 404);
    assert.deepEqual(await everything(), outside);
  });

  it("removes the people nobody invited, and keeps and lists the rest", async () => {
    const report = await load(
      decided([
        file(
          "crew.csv",
          "Name,Email,Rate\nAlder,alder7@example.test,10\nBirch,birch7@example.test,11\nCedar,,12\n",
        ),
        file("places.csv", "ID,Name\nL1,Shed\n", "location"),
      ]),
    );
    const list = await waiting();
    const named = (name: string) => {
      const found = list.find((p) => p.name === name);
      assert.ok(found, name);
      return found;
    };
    const old = await look(report.id);
    assert.ok(old.state === "ready");
    assert.deepEqual(
      [old.removed, old.by_kind?.person, old.kept.invited],
      [4, 3, 0],
    );
    const answer = await call("POST", `/sites/${site.id}/people/invite`, {
      site_id: site.id,
      roles: ["Technician"],
      people: [named("Alder"), named("Birch")].map(({ id, email }) => ({
        id,
        email,
      })),
    });
    const [alder] = (answer.body as { results: ImportedInviteResult[] })
      .results;
    assert.ok(alder?.status === "invited");
    const joined = await call(
      "POST",
      `/links/${alder.link.token}`,
      {
        password: "invented valley cable latch",
        client: "phone",
        device_id: randomUUID(),
      },
      {},
    );
    assert.equal(joined.status, 200);
    const kept = await about([named("Alder").id, named("Birch").id]);
    const stale = await sendUndo(report.id, old);
    assert.deepEqual([stale.status, errorOf(stale)], [409, "undo_changed"]);
    const now = await look(report.id);
    assert.ok(now.state === "ready");
    assert.deepEqual(
      [now.removed, now.by_kind?.person, now.kept.invited],
      [2, 1, 2],
    );
    const both = await Promise.all([
      sendUndo(report.id, now),
      sendUndo(report.id, now),
    ]);
    assert.deepEqual(
      both.map((r) => r.status),
      [200, 200],
    );
    assert.deepEqual(both[0]?.body, both[1]?.body);
    const undone = parseImportReport(both[0]?.body);
    assert.deepEqual(
      undone.kept.map(({ id: _, ...k }) => k),
      [
        { kind: "person", code: null, name: "Alder", reason: "invited" },
        { kind: "person", code: null, name: "Birch", reason: "invited" },
      ],
    );
    assert.deepEqual(await about([named("Alder").id, named("Birch").id]), kept);
    assert.deepEqual(await waiting(), []);
    const [cedar] = await one(
      `SELECT p.deleted_at IS NOT NULL AS gone, i.deleted_at IS NOT NULL AS pending_gone
       FROM person p JOIN import_person i USING (id) WHERE p.id = $1`,
      named("Cedar").id,
    );
    assert.deepEqual(cedar, { gone: true, pending_gone: true });
    assert.equal((await look(report.id)).state, "undone");
    // The same file again: who stayed is matched, who went comes in anew.
    const again = await load(
      decided([
        file(
          "crew.csv",
          "Name,Email,Rate\nAlder,alder7@example.test,10\nCedar,,12\n",
        ),
      ]),
    );
    assert.deepEqual(told(again), [
      ["person", "Alder", "no_change"],
      ["person", "Cedar", "new"],
    ]);
    assert.notEqual(idOf(again, "Cedar"), named("Cedar").id);
  });

  async function order(tx: ActorTx, s: string, person: string) {
    const member = await createRecord(tx, "site_member", {
      site_id: s,
      person_id: person,
      roles: ["Technician"],
    });
    const location = await createRecord(tx, "location", {
      site_id: s,
      name: "Pump room",
    });
    const made = await createRecord(tx, "work_order", {
      site_id: s,
      location_id: location.id,
      title: "Check outlet valve",
      work_type: "corrective",
      status: "approved",
      urgency: "normal",
      priority: 3,
      target_from: "2026-12-01T00:00:00Z",
      finish_by: "2026-12-31T00:00:00Z",
      lead_id: person,
    });
    await removeRecord(tx, "site_member", member.id);
    return made.id;
  }

  it("blocks the whole undo while something outside the batch depends on a person", async () => {
    const report = await load(
      decided([
        file("crew.csv", "Name\nHazel\nHolly\nLinden\n"),
        file("places.csv", "ID,Name\nL1,Shed\n", "location"),
      ]),
    );
    const elsewhere = await h.createSite("Secret yard", []);
    const work = await withActor(h.pool, h.admin, async (tx) => {
      await order(tx, elsewhere.id, idOf(report, "Holly"));
      return order(tx, site.id, idOf(report, "Hazel"));
    });
    const before = await everything();
    const blocked = await look(report.id);
    assert.ok(blocked.state === "blocked");
    assert.deepEqual(
      blocked.dependents.map((d) => [
        d.kind,
        d.count,
        d.on,
        d.records.map((r) => [r.id, r.name]),
      ]),
      [
        ["work_order", 1, 1, [[work, "Check outlet valve"]]],
        ["person_use", 1, 1, [[idOf(report, "Holly"), "Holly"]]],
      ],
    );
    assert.doesNotMatch(JSON.stringify(blocked), /Secret|Pump/);
    const refused = await call("POST", imports(`${report.id}/undo`), {
      digest: "0".repeat(64),
    });
    assert.deepEqual([refused.status, errorOf(refused)], [409, "undo_changed"]);
    assert.deepEqual(await everything(), before);
  });

  it("lets an invite or the undo win a race, and never half of each", async () => {
    for (let turn = 0; turn < 6; turn++) {
      const report = await load(
        decided([
          file(
            "crew.csv",
            `Name,Email\nOne ${turn},one8.${turn}@example.test\nTwo ${turn},two8.${turn}@example.test\n`,
          ),
        ]),
      );
      const chosen = await waiting();
      const undo = await look(report.id);
      const [invited, undone] = await Promise.all([
        invite(chosen, ["Storekeeper"]),
        sendUndo(report.id, undo),
      ]);
      const live = await one(
        `SELECT p.id, l.id IS NOT NULL AS login FROM import_person i JOIN person p USING (id)
         LEFT JOIN login l ON l.person_id = p.id
         WHERE i.batch_id = $1 AND p.deleted_at IS NULL`,
        report.id,
      );
      if (undone.status === 200) {
        assert.deepEqual(invited, ["not_found", "not_found"]);
        assert.deepEqual(live, []);
      } else {
        assert.equal(errorOf(undone), "undo_changed");
        assert.ok(live.some((p) => p.login));
        assert.equal(
          (await sendUndo(report.id, await look(report.id))).status,
          200,
        );
      }
      assert.deepEqual(await waiting(), []);
    }
  });

  it("never deadlocks against another site's import, an invite of a storekeeper or an ended access", async () => {
    const other = await h.createSite("Mirror", [importer], ["Admin"]);
    for (let turn = 0; turn < 5; turn++) {
      const stocked = (order: readonly string[]) =>
        decided([
          file(
            "crew.csv",
            `Name,Email\n${order.map((n) => `${n} ${turn},${n}9.${turn}@example.test`).join("\n")}\n`,
          ),
          file(
            "parts.csv",
            `ID,Name,Unit\nP${turn},Belt ${turn},each\n`,
            "part",
          ),
        ]);
      const held = await load(
        decided([
          file(
            "k.csv",
            `Name,Email\nKeeper ${turn},keeper9.${turn}@example.test\n`,
          ),
        ]),
      );
      const keeper = (await waiting()).filter(
        (p) => p.id === idOf(held, `Keeper ${turn}`),
      );
      const here = stocked(["ann", "bob", "cat"]);
      const there = stocked(["cat", "bob", "ann"]);
      const [a, b] = [await preview(here), await preview(there, other.id)];
      const [left, right, invited] = await Promise.all([
        run(here, a.digest),
        run(there, b.digest, { s: other.id }),
        invite(keeper, ["Storekeeper"]),
      ]);
      assert.deepEqual(invited, ["invited"]);
      // One site has the emails; the other is told they are no longer free.
      assert.deepEqual([left.status, right.status].sort(), [201, 409]);
      const [ended, next] = await Promise.all([
        call("POST", `/people/${keeper[0]?.id}/end-access`),
        preview(stocked(["dan"])).then((p) => run(stocked(["dan"]), p.digest)),
      ]);
      assert.ok(ended.status < 500, JSON.stringify(ended.body));
      assert.ok(next.status < 500, JSON.stringify(next.body));
    }
  });

  /** Runs `work` with every write to `table` first doing `sql`, as something going wrong there would. */
  async function when<T>(table: string, sql: string, work: () => Promise<T>) {
    await h.pool.query(`
      CREATE FUNCTION test_when() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN ${sql}; RETURN NEW; END $$;
      CREATE TRIGGER test_when BEFORE INSERT OR UPDATE ON ${table}
        FOR EACH ROW EXECUTE FUNCTION test_when()`);
    try {
      return await work();
    } finally {
      await h.pool.query(
        `DROP TRIGGER test_when ON ${table}; DROP FUNCTION test_when()`,
      );
    }
  }
  /** Sends `work`, and changes Hum once it waits at the first write to `table`. */
  async function during(
    table: string,
    work: () => Promise<Answered>,
    change: (tx: ActorTx) => Promise<unknown>,
  ) {
    const stop = "pg_advisory_xact_lock(1483)";
    return when(table, `PERFORM ${stop}`, async () => {
      let sent: Promise<Answered> | undefined;
      await withActor(h.pool, h.admin, async (tx) => {
        await tx.client.query(`SELECT ${stop}`);
        sent = work();
        await queued(sent);
        await withActor(h.pool, h.admin, change);
      });
      assert.ok(sent);
      return sent;
    });
  }
  async function queued(work: Promise<unknown>) {
    let ended = false;
    const end = () => {
      ended = true;
    };
    work.then(end, end);
    for (let tries = 0; tries < 200 && !ended; tries++) {
      const waiting = await one(
        "SELECT 1 FROM pg_stat_activity WHERE wait_event = 'advisory' AND datname = current_database()",
      );
      if (waiting.length > 0) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.fail("never waited for the lock");
  }
  /** What a refused request logs, with nothing in it about anyone. */
  async function refusal(t: TestContext, work: () => Promise<Answered>) {
    const logged = t.mock.method(console, "error", () => {});
    const before = await everything();
    const res = await work();
    logged.mock.restore();
    assert.deepEqual(res, { status: 500, body: "Internal Server Error" });
    assert.deepEqual(await everything(), before);
    const lines = logged.mock.calls.flatMap((c) => c.arguments);
    assert.doesNotMatch(
      inspect(lines, { depth: 9, showHidden: true }),
      /Tansy|Sorrel|@example|61\.75|broken\.example/,
    );
    return lines.map(String);
  }
  async function stocked() {
    await withActor(h.pool, h.admin, async (tx) => {
      const room = await createRecord(tx, "storeroom", {
        site_id: site.id,
        name: "Main store",
      });
      await createRecord(tx, "storeroom_bin", {
        site_id: site.id,
        storeroom_id: room.id,
        name: "A-01",
      });
    });
  }
  const PLACES = file("places.csv", "ID,Name\nL1,Shed\n", "location");
  const MACHINES = file("machines.csv", "ID,Name,At\nA1,Mill,L1\n", "asset");
  const PARTS = file(
    "parts.csv",
    "ID,Name,Unit,Store,Bin,Quantity,Cost\nP1,Belt,each,Main store,A-01,8,2.50\n",
    "part",
  );
  const crew = () =>
    file(
      "crew.csv",
      `Name,Email,Rate\nTansy ${people},tansy.${people}@example.test,61.75\nSorrel ${people},,\nBad,broken.example,61.75\n`,
    );

  it("answers people refused with nothing changed as a failure, keeps nothing and logs no one", async (t) => {
    await stocked();
    const send = decided([PLACES, MACHINES, PARTS, crew()]);
    const { digest } = await preview(send);
    const id = randomUUID();
    const sent = () => run(send, digest, { id });
    // Someone already here takes a row's name, but only inside the import.
    assert.deepEqual(
      await when(
        "import_batch",
        `UPDATE person SET name = 'Sorrel ${people}' WHERE id = '${importer}'`,
        () => refusal(t, sent),
      ),
      ["Error: import refused at record 5: person not stored, preview_changed"],
    );
    // Late: people, places and parts are in, and the stock can't be booked.
    assert.deepEqual(
      await when("part", "NEW.tracks_serial_spares := true", () =>
        refusal(t, sent),
      ),
      [
        "Error: import refused at record 3: opening stock withheld, invalid_serial_number",
      ],
    );
    // PostgreSQL quotes the whole row it refuses, an error row's cells included.
    await h.pool.query(
      "ALTER TABLE import_batch_row ADD CONSTRAINT test_no_error CHECK (result <> 'error') NOT VALID",
    );
    try {
      assert.deepEqual(await refusal(t, sent), [
        "Error: import refused: database, 23514, test_no_error, import_batch_row",
      ]);
    } finally {
      await h.pool.query(
        "ALTER TABLE import_batch_row DROP CONSTRAINT test_no_error",
      );
    }
    await h.pool.query(
      "ALTER TABLE import_person ADD CONSTRAINT test_no_rate CHECK (rate IS NULL) NOT VALID",
    );
    try {
      assert.deepEqual(await refusal(t, sent), [
        "Error: import refused: database, 23514, test_no_rate, import_person",
      ]);
    } finally {
      await h.pool.query(
        "ALTER TABLE import_person DROP CONSTRAINT test_no_rate",
      );
    }
    assert.equal((await preview(send)).digest, digest);
    assert.equal((await sent()).status, 201);
  });

  it("shows the new preview when someone takes a row's name while the import writes", async () => {
    const colleague = await h.person(`Colleague ${people}`);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: colleague,
        roles: ["Technician"],
      }),
    );
    const send = decided([PLACES, crew()]);
    const { digest } = await preview(send);
    const res = await during(
      "import_batch",
      () => run(send, digest),
      (tx) =>
        updateRecord(tx, "person", colleague, { name: `Sorrel ${people}` }),
    );
    assert.deepEqual([res.status, errorOf(res)], [409, "preview_changed"]);
    const now = parseImportPreview((res.body as Sent).preview);
    assert.notEqual(now.digest, digest);
    assert.equal(
      now.outcomes.find((o) => o.name === `Sorrel ${people}`)?.result,
      "no_change",
    );
    assert.deepEqual(
      await one("SELECT 1 FROM import_batch WHERE site_id = $1", site.id),
      [],
    );
    assert.deepEqual(await waiting(), []);
  });

  it("puts a refused undo back, stock and people included, and shows what changed when something did", async (t) => {
    await stocked();
    const report = await load(decided([PLACES, MACHINES, PARTS, crew()]));
    const undo = await look(report.id);
    const send = () => sendUndo(report.id, undo);
    const tansy = idOf(report, `Tansy ${people}`);
    assert.deepEqual(
      await when(
        "location",
        `UPDATE person SET name = name || '!' WHERE id = '${tansy}'`,
        () => refusal(t, send),
      ),
      ["Error: import refused: people not removed, preview_changed"],
    );
    await h.pool.query(
      "ALTER TABLE import_person ADD CONSTRAINT test_no_undo CHECK (deleted_at IS NULL) NOT VALID",
    );
    try {
      assert.deepEqual(await refusal(t, send), [
        "Error: import refused: database, 23514, test_no_undo, import_person",
      ]);
    } finally {
      await h.pool.query(
        "ALTER TABLE import_person DROP CONSTRAINT test_no_undo",
      );
    }
    assert.deepEqual(await look(report.id), undo);

    const res = await during("location", send, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: tansy,
        roles: ["Technician"],
      }),
    );
    assert.deepEqual([res.status, errorOf(res)], [409, "undo_changed"]);
    const now = parseImportUndo((res.body as Sent).undo);
    assert.ok(now.state === "blocked");
    assert.deepEqual(
      now.dependents.map((d) => d.kind),
      ["person_use"],
    );
    assert.equal((await waiting()).length, 2);
    assert.deepEqual(
      await one(
        "SELECT on_hand::float8 AS on_hand FROM part_bin WHERE site_id = $1 AND deleted_at IS NULL",
        site.id,
      ),
      [{ on_hand: 8 }],
    );
  });

  it("leaves assets free for people and parts, and stock too for people alone", async () => {
    await stocked();
    const holding = (keys: string[], work: () => Promise<void>) =>
      withActor(h.pool, h.admin, async (tx) => {
        for (const key of keys)
          await tx.client.query(
            "SELECT pg_advisory_xact_lock(hashtextextended($1 || ':' || $2, 0))",
            [key, site.id],
          );
        await work();
      });
    const soon = async (work: Promise<Answered>, status: number) => {
      const res = await Promise.race([
        work,
        new Promise<null>((done) => setTimeout(done, 5000, null).unref()),
      ]);
      assert.equal(res?.status, status, JSON.stringify(res?.body));
    };
    for (const [files, held] of [
      [[crew()], ["asset", "location", "part-reservations"]],
      [
        [PARTS, crew()],
        ["asset", "location"],
      ],
    ] as const) {
      const send = decided([...files]);
      const { digest } = await preview(send);
      const id = randomUUID();
      await holding([...held], () => soon(run(send, digest, { id }), 201));
      const undo = await look(id);
      await holding([...held], () => soon(sendUndo(id, undo), 200));
    }
    // With an asset in it too, it waits for the assets before it takes the stock.
    const all = decided([PLACES, MACHINES, PARTS, crew()]);
    const { digest } = await preview(all);
    const id = randomUUID();
    let undo: ImportUndo | undefined;
    for (const start of [
      () => run(all, digest, { id }),
      () => {
        assert.ok(undo);
        return sendUndo(id, undo);
      },
    ]) {
      let sent: Promise<Answered> | undefined;
      await holding(["asset"], async () => {
        sent = start();
        await queued(sent);
        const [stock] = await one(
          "SELECT pg_try_advisory_xact_lock(hashtextextended('part-reservations:' || $1, 0)) AS free",
          site.id,
        );
        assert.equal(stock.free, true);
      });
      const done = await sent;
      assert.ok(done && done.status < 300, JSON.stringify(done?.body));
      undo = await look(id);
    }
  });

  it("never deadlocks among an import or undo of any mix, an invite, a stock movement and an asset change", async () => {
    await stocked();
    const [bin] = await one(
      "SELECT id FROM storeroom_bin WHERE site_id = $1",
      site.id,
    );
    const [asset, part, places] = await withActor(
      h.pool,
      h.admin,
      async (tx) => {
        const [a, b] = [
          await createRecord(tx, "location", {
            site_id: site.id,
            name: "East",
          }),
          await createRecord(tx, "location", {
            site_id: site.id,
            name: "West",
          }),
        ];
        return [
          await createRecord(tx, "asset", {
            site_id: site.id,
            location_id: a.id,
            name: "Press",
          }),
          await createRecord(tx, "part", {
            organisation_id: site.organisation_id,
            site_id: site.id,
            name: "Shim",
            stock_unit: "each",
          }),
          [a.id, b.id],
        ] as const;
      },
    );
    const mixes = [
      (turn: number) => [crewOf(turn)],
      (turn: number) => [PARTS, crewOf(turn)],
      () => [PARTS],
      (turn: number) => [crewOf(turn), PARTS, MACHINES, PLACES],
    ];
    const crewOf = (turn: number) =>
      file(
        "crew.csv",
        `Name,Email\nAnn ${turn},ann14.${turn}@example.test\nBob ${turn},bob14.${turn}@example.test\n`,
      );
    for (const [turn, mix] of [...mixes, ...mixes].entries()) {
      const send = decided(mix(turn));
      const { digest } = await preview(send);
      const keeper = await load(
        decided([
          file(
            "k.csv",
            `Name,Email\nKeep ${turn},keep14.${turn}@example.test\n`,
          ),
        ]),
      );
      const chosen = (await waiting()).filter(
        (p) => p.id === idOf(keeper, `Keep ${turn}`),
      );
      const beside = (step: number) => [
        call("POST", `/sites/${site.id}/parts/opening-balances`, {
          source: "person",
          rows: [
            { part_id: part.id, bin_id: bin.id, quantity: 1, unit_cost: 1 },
          ],
        }),
        call("POST", `/assets/${asset.id}/move`, {
          from: { location_id: places[step % 2], parent_id: null },
          to: { location_id: places[(step + 1) % 2], parent_id: null },
        }),
      ];
      const id = randomUUID();
      const [ran, ...others] = await Promise.all([
        run(send, digest, { id }),
        ...beside(0),
        invite(chosen, ["Storekeeper"]).then((body) => ({ status: 200, body })),
      ]);
      const undo = await look(id);
      const undone = await Promise.all([sendUndo(id, undo), ...beside(1)]);
      assert.deepEqual(
        [ran, ...others, ...undone].map((r) => r.status),
        [201, 200, 200, 200, 200, 200, 200],
        JSON.stringify([ran, ...others, ...undone]).slice(0, 900),
      );
    }
  });

  it("refuses everyone but this site's Admin on every import route", async () => {
    const report = await load(
      decided([file("crew.csv", "Name,Email\nPrivet,privet10@example.test\n")]),
    );
    const undo = await look(report.id);
    const send = decided([file("b.csv", "Name\nQuince\n")]);
    const { digest } = await preview(send);
    const manager = await h.person(`Manager ${people}`);
    const stranger = await h.person(`Stranger ${people}`);
    await h.createSite("Elsewhere", [stranger], ["Admin"]);
    await withActor(h.pool, h.admin, (tx) =>
      createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: manager,
        roles: ["Manager"],
      }),
    );
    const invited = await call("POST", `/sites/${site.id}/guests`, {
      name: "Visitor",
      email: `visitor.${people}@example.test`,
      ends_on: "2099-01-01",
    });
    assert.equal(invited.status, 201, JSON.stringify(invited.body));
    const link = (invited.body as { link: { token: string } }).link;
    const joined = await call(
      "POST",
      `/links/${link.token}`,
      {
        password: "invented valley cable latch",
        client: "phone",
        device_id: randomUUID(),
      },
      {},
    );
    const visitor = h.bearer((joined.body as { token: string }).token);
    const made = await call(
      "POST",
      "/agents",
      {
        name: `Bot ${people}`,
        acts_for_id: null,
        sites: [{ site_id: site.id, roles: ["Manager"] }],
        company_role: null,
      },
      h.bearer((await h.signIn(h.admin)).token),
    );
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const { key } = parseAgentWithKey(made.body).key;
    const tokens = await Promise.all(
      [manager, stranger].map(async (id) =>
        h.bearer((await h.signIn(id)).token),
      ),
    );
    const callers = [
      ...tokens,
      visitor,
      {},
      { authorization: `Bearer ${key}` },
    ];
    const state = await everything();
    for (const [i, who] of callers.entries())
      for (const [method, path, body] of [
        ["GET", imports(), undefined],
        ["GET", imports(report.id), undefined],
        ["GET", imports(`${report.id}/undo`), undefined],
        ["POST", imports("preview"), send],
        ["POST", imports("read"), { file_name: "b.csv", file: "" }],
        ["POST", imports(), { ...send, digest, id: randomUUID() }],
        [
          "POST",
          imports(`${report.id}/undo`),
          { digest: undo.state === "ready" ? undo.digest : "" },
        ],
        ["GET", `/people?site=${site.id}&include=not_invited`, undefined],
      ] as const) {
        const res = await call(method, path, body, who);
        // A Manager reads People & roles, without anyone an import brought in.
        const reads = i === 0 && path.startsWith("/people");
        assert.ok(
          reads || [401, 403, 404].includes(res.status),
          `${i} ${method} ${path} ${res.status}`,
        );
        assert.doesNotMatch(JSON.stringify(res.body), /privet10|Privet/);
      }
    const changed = Object.entries(await everything()).filter(
      ([table, d]) => state[table] !== d,
    );
    assert.deepEqual(
      changed
        .map(([table]) => table)
        .filter((t) => !["auth_session", "agent_key", "agent"].includes(t)),
      [],
    );
  });

  it("gives a later kind the person its row names, by the row, inside the batch", async () => {
    const files: PlanSource[] = [
      {
        name: "crew.csv",
        table: {
          headers: ["Name", "Email"],
          header_row: 1,
          rows: [
            { row: 2, cells: ["Moss", "moss11@example.test"] },
            { row: 3, cells: ["Elm", "elm11.example"] },
          ],
        },
        mapping: { kind: "person", columns: ["name", "email"], identify: null },
      },
    ];
    // What a work order planner would add for its Assigned To and Completed By.
    const jobs: PersonMention[] = (
      [
        [2, "assigned_to", "Moss"],
        [2, "completed_by", "Reed"],
        [3, "completed_by", "Moss"],
      ] as const
    ).map(([row, field, name]) => ({
      source: "jobs.csv",
      row,
      source_id: `W${row}`,
      field,
      name,
      email: null,
    }));
    const batchId = randomUUID();
    const stored = await withActor(h.appPool, importer, async (tx) => {
      const read = readPeople(files);
      read.mentions.push(...jobs);
      const plan = planImportSet(
        files,
        {
          locations: [],
          assets: [],
          people: await peopleAt(tx.client, site.id, read.mentions),
        },
        undefined,
        undefined,
        { read },
      );
      const lead: ImportOrigin = {
        source: "jobs.csv",
        row: 2,
        field: "assigned_to",
      };
      assert.equal(plannedPerson(plan.people, lead).importable, true);
      assert.equal(
        plannedPerson(plan.people, at("crew.csv", 3)).importable,
        false,
      );
      await createRecord(tx, "import_batch", {
        id: batchId,
        site_id: site.id,
        number: 1,
        kind: "person",
        file_name: "crew.csv",
        headers: "[]",
        columns: "[]",
        digest: "c".repeat(64),
      });
      const personId = personIds(
        await storeReviewedPeople(
          tx,
          site.id,
          batchId,
          plan.people.people.map(({ match, rate, importable }) => ({
            match,
            rate,
            error: !importable,
          })),
          plan.people.merges,
        ),
      );
      assert.throws(() => personId(at("crew.csv", 3)), /no person/);
      assert.throws(() => personId({ ...lead, row: 9 }), /no person/);
      return {
        lead: personId(lead),
        moss: personId(at("crew.csv", 2)),
        completed: personId({ ...lead, field: "completed_by" }),
        later: personId({ ...lead, row: 3, field: "completed_by" }),
      };
    });
    const rows = await one(
      "SELECT p.id, p.name FROM import_person i JOIN person p USING (id) WHERE batch_id = $1 ORDER BY p.name",
      batchId,
    );
    assert.deepEqual(rows, [
      { id: stored.moss, name: "Moss" },
      { id: stored.completed, name: "Reed" },
    ]);
    assert.equal(stored.lead, stored.moss);
    assert.equal(stored.later, stored.moss);
  });
});
