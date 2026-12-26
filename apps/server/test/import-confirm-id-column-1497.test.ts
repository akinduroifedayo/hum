import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { updateRecord, withActor } from "@hum/db";
import {
  type ImportField,
  type ImportMapping,
  type ImportPreview,
  type ImportReport,
  type ImportSelection,
  parseImportBatches,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
  parseSavedMatches,
} from "@hum/session";
import { TextReader, Uint8ArrayWriter, ZipWriter } from "@zip.js/zip.js";
import { asked, from, needed, takingSuggestions } from "./import-answers.ts";
import {
  callHeaders,
  count,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

type Kind = "asset" | "location";
type Headers = Record<string, string>;
type Values = Record<string, unknown>;
type Choice = Partial<
  Pick<ImportSelection, "continues" | "confirmed_id_column" | "header_row">
>;
type Sent = { file_name: string; file: string; sources: ImportSelection[] };

const HEADS: Readonly<Record<string, ImportField>> = {
  Name: "name",
  Title: "name",
  Parent: "parent",
  Location: "location",
  "Stands at": "location",
};

const HALLS = "ID,Name,Parent\nL1,Kiln Hall,\nL2,Coil Bay,L1\nL3,Dock,\n";
const PUMPS =
  "ID,Name,Location\nA1,Coil press,L2\nA2,Coil pump,L2\nA3,Quench fan,L1\n";
/** Newer files under new headings, each with a record Hum doesn't have. */
const NEWER = {
  location: "Tag,Title\nL1,Kiln Hall II\nL2,Coil Bay II\nL9,Annex\n",
  asset:
    "Tag,Title,Stands at\nA1,Coil press II,L2\nA2,Coil pump II,L2\nA9,Hoist,L2\n",
};

const mappingOf = (
  kind: Kind,
  csv: string,
  identify: number | null = 0,
): ImportMapping => ({
  kind,
  columns: (csv.split("\n")[0] ?? "")
    .split(",")
    .map((head) => HEADS[head] ?? null),
  identify,
});

function sheet(
  kind: Kind,
  csv: string,
  {
    identify = 0,
    file_name = `${kind}s.csv`,
    ...choice
  }: Choice & { identify?: number | null; file_name?: string } = {},
): Sent {
  return {
    file_name,
    file: Buffer.from(csv).toString("base64"),
    sources: [
      {
        sheet: null,
        header_row: 1,
        mappings: [mappingOf(kind, csv, identify)],
        ...choice,
      },
    ],
  };
}

/** A workbook of these sheets, each given as CSV. */
async function workbook(sheets: Record<string, string>): Promise<string> {
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const office =
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const names = Object.keys(sheets);
  const parts: Record<string, string> = {
    "xl/workbook.xml": `<workbook xmlns="${main}" xmlns:r="${office}"><sheets>${names
      .map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="r${i + 1}"/>`)
      .join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names
      .map(
        (_, i) =>
          `<Relationship Id="r${i + 1}" Type="${office}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
      )
      .join("")}</Relationships>`,
  };
  for (const [i, name] of names.entries())
    parts[`xl/worksheets/sheet${i + 1}.xml`] =
      `<worksheet xmlns="${main}"><sheetData>${(sheets[name] ?? "")
        .trim()
        .split("\n")
        .map(
          (line, r) =>
            `<row r="${r + 1}">${line
              .split(",")
              .map(
                (cell, c) =>
                  `<c r="${String.fromCharCode(65 + c)}${r + 1}" t="inlineStr"><is><t>${cell}</t></is></c>`,
              )
              .join("")}</row>`,
        )
        .join("")}</sheetData></worksheet>`;
  const zip = new ZipWriter(new Uint8ArrayWriter());
  for (const [name, xml] of Object.entries(parts))
    await zip.add(name, new TextReader(xml));
  return Buffer.from(await zip.close()).toString("base64");
}

const results = ({ outcomes }: Pick<ImportPreview, "outcomes">) =>
  outcomes.map((o) => [o.source_id, o.result, o.reason?.code ?? null]);

describe("confirming a renamed ID column (#1497)", () => {
  let h: SyncHarness;
  let ada: Headers;
  let site: string;

  before(async () => {
    h = await startSyncHarness();
    ada = h.bearer((await h.signIn(h.admin)).token);
  });
  after(() => h.close());
  const newSite = async () =>
    (await h.createSite(`Plant ${randomUUID().slice(0, 8)}`, [])).id;
  beforeEach(async () => {
    site = await newSite();
  });

  async function call(
    who: Headers,
    method: string,
    path: string,
    body?: Values,
  ) {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: callHeaders(who),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Values };
  }
  const imports = () => `/api/sites/${site}/imports`;
  const see = (files: Sent[], who = ada) =>
    call(who, "POST", `${imports()}/preview`, { files });
  const answers = takingSuggestions(({ files }) => see(files as Sent[]));
  async function preview(...files: Sent[]): Promise<ImportPreview> {
    const { status, body } = await answers.preview({ files });
    assert.equal(status, 200, JSON.stringify(body));
    return parseImportPreview(body);
  }
  const confirm = (
    files: Sent[],
    digest: string,
    id: string = randomUUID(),
    who = ada,
  ) => call(who, "POST", imports(), { ...answers.sent({ files }), id, digest });
  async function run(...files: Sent[]): Promise<ImportReport> {
    const { digest } = await preview(...files);
    const { status, body } = await confirm(files, digest);
    assert.equal(status, 201, JSON.stringify(body));
    return parseImportReport(body);
  }
  const idOf = (report: ImportReport, source: string): string => {
    const id = report.outcomes.find((o) => o.source_id === source)?.record_id;
    assert.ok(id, `${source} came in`);
    return id;
  };
  const nameOf = async (kind: Kind, id: string) =>
    (await h.pool.query(`SELECT name FROM ${kind} WHERE id = $1`, [id])).rows[0]
      ?.name;
  const rename = async (kind: Kind, id: string, name: string) =>
    assert.equal(
      (await call(ada, "PATCH", `/api/${kind}s/${id}`, { name })).status,
      200,
    );
  const total = (table: string) =>
    count(h.pool, `SELECT count(*) AS n FROM ${table} WHERE site_id = $1`, [
      site,
    ]);
  async function undoing(batch: { id: string }) {
    const path = `${imports()}/${batch.id}/undo`;
    const plan = parseImportUndo((await call(ada, "GET", path)).body);
    assert.ok(plan.state === "ready", JSON.stringify(plan));
    const { digest } = plan;
    return () => call(ada, "POST", path, { digest });
  }
  /** A checksum of every table. Only the session reading it may move. */
  async function database() {
    const { rows: tables } = await h.pool.query<{ name: string }>(
      `SELECT table_name AS name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
         AND table_name <> 'auth_session' ORDER BY 1`,
    );
    const { rows } = await h.pool.query(
      tables
        .map(
          ({ name }) =>
            `SELECT '${name}' AS name, md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS sum FROM "${name}" t`,
        )
        .join(" UNION ALL ")
        .concat(" ORDER BY name"),
    );
    return rows;
  }
  /** Both routes refuse the files the same way, and nothing anywhere is written. */
  async function refused(
    files: Sent[],
    error: Values,
    status = 409,
    who = ada,
  ) {
    const was = await database();
    const seen = await see(files, who);
    assert.deepEqual([seen.status, seen.body], [status, error]);
    const sent = await confirm(files, "0".repeat(64), randomUUID(), who);
    assert.deepEqual([sent.status, sent.body], [status, error]);
    assert.deepEqual(await database(), was);
  }
  const unconfirmed = (
    source: string,
    kind: Kind,
    value: string,
    batch = 1,
  ) => ({
    error: "identifier_unconfirmed",
    batch,
    heading: "ID",
    value,
    source,
    kind,
  });
  const first = () => run(sheet("location", HALLS), sheet("asset", PUMPS));

  describe("explicit ID confirmation context", () => {
    const choose = (file: Sent, choice: Partial<ImportSelection>): Sent => ({
      ...file,
      sources: file.sources.map((s) => ({ ...s, ...choice })),
    });
    const ask = async (files: Sent[], heading = "ID") => {
      const { status, body } = await see(files);
      assert.deepEqual(
        [status, body.error, body.heading],
        [409, "identifier_unconfirmed", heading],
      );
      assert.equal(typeof body.context, "string");
      return body.context as string;
    };
    for (const kind of ["location", "asset"] as const)
      it(`${kind}: zero overlap asks before preview and writes only on Import`, async () => {
        const was = await first();
        const file = choose(
          sheet(
            kind,
            kind === "location"
              ? "Tag,Title\nN1,Garden\n"
              : "Tag,Title,Stands at\nN1,Shear,L2\n",
          ),
          { continues: was.id, continues_file: `${kind}s.csv` },
        );
        const before = await database();
        const context = await ask([file]);
        assert.equal(
          (await confirm([file], "0".repeat(64))).body.error,
          "identifier_unconfirmed",
        );
        const numeric = choose(file, { confirmed_id_column: 0 });
        assert.equal((await see([numeric])).body.error, "no_shared_ids");
        const yes = choose(numeric, { id_context: { [kind]: context } });
        const seen = await preview(yes);
        assert.deepEqual(
          [seen.counts.new, seen.counts.refreshed, seen.missing.length],
          [1, 0, 3],
        );
        assert.deepEqual(await database(), before);
        const report = await run(yes);
        const again = parseImportReport(
          (await call(ada, "GET", `${imports()}/${report.id}`)).body,
        );
        assert.equal(again.sources?.[0]?.continues_file, `${kind}s.csv`);
        assert.equal(again.sources?.[0]?.continues, was.id);
        assert.deepEqual(again.read_as, seen.read_as);
        // The exact same upload now fits outright. A stale tick still cannot be replayed.
        assert.equal((await see([yes])).body.error, "bad_request");
        assert.equal(
          (await confirm([yes], seen.digest)).body.error,
          "bad_request",
        );
        assert.equal((await preview(file)).counts.no_change, 1);
        assert.equal(await total(kind), 4);
      });

    it("an older selection keeps its own origin and the actual latest ID heading", async () => {
      const was = await first();
      const from = { continues: was.id, continues_file: "locations.csv" };
      const next = choose(
        sheet("location", "Key,Name\nL1,Kiln Hall\nN1,New Hall\n"),
        from,
      );
      const prior = await run(
        sheet("location", "Tag,Name\nL1,Kiln Hall\nN2,Creek\n", {
          continues: was.id,
          confirmed_id_column: 0,
          file_name: "may.csv",
        }),
      );
      const { body } = await see([next]);
      assert.deepEqual(body.previous, {
        import: { id: prior.id, number: 2 },
        file: "may.csv",
      });
      assert.equal(body.batch, 1);
      const context = await ask([next], "Tag");
      const yes = choose(next, {
        confirmed_id_column: 0,
        id_context: { location: context },
      });
      const seen = await preview(yes);
      assert.equal(seen.read_as?.[0]?.continues?.import.id, was.id);
      const report = await run(yes);
      assert.equal(report.sources?.[0]?.continues_file, "locations.csv");
      assert.equal(report.sources?.[0]?.continues, was.id);
    });

    it("only an explicit, genuinely renamed, unmapped ID can start a new range", async () => {
      const was = await first();
      const selected = { continues: was.id, continues_file: "locations.csv" };
      const source = sheet("location", "Tag,Name\nN1,Park\n");
      assert.equal((await see([source])).body.error, "sources_needed");
      for (const choice of [{}, { confirmed_id_column: 0 }])
        assert.equal(
          (await see([choose(source, { continues: was.id, ...choice })])).body
            .error,
          "no_shared_ids",
        );
      for (const csv of [
        ",Name\nN1,Park\n",
        "1,Name\nN1,Park\n",
        "Tag,Name,tAg\nN1,Park,N2\n",
        "Tag,Name,ID\nN1,Park,L2\n",
        "Tag,Name\n,Park\n",
        "Name,Tag\nPark,N1\n",
      ]) {
        const invalid = choose(sheet("location", csv), selected);
        assert.ok(
          ["no_shared_ids", "identified_by_other_column"].includes(
            String((await see([invalid])).body.error),
          ),
          csv,
        );
      }
      const file = choose(source, selected);
      const yes = choose(file, {
        confirmed_id_column: 0,
        id_context: { location: await ask([file]) },
      });
      const person = await h.person(`Mona ${randomUUID().slice(0, 6)}`);
      const mona = h.bearer((await h.signIn(person)).token);
      await refused([yes], { error: "not_found" }, 404, mona);
      site = (await h.createSite("Garden", [person], ["Manager"])).id;
      await refused([yes], { error: "role_refused" }, 403, mona);
      await refused([yes], { error: "bad_request" }, 400);
    });

    it("another system's same numbers are additions, never a refresh", async () => {
      const north = await run(sheet("location", "ID,Name\nL1,North\n"));
      const south = await run(
        sheet("location", "ID,Name\nN1,South\n", { continues: null }),
      );
      const file = choose(sheet("location", "Tag,Name\nN1,North Annex\n"), {
        continues: north.id,
        continues_file: "locations.csv",
      });
      const yes = choose(file, {
        confirmed_id_column: 0,
        id_context: { location: await ask([file]) },
      });
      assert.notEqual(
        (await see([choose(yes, { continues: south.id })])).status,
        200,
      );
      const report = await run(yes);
      assert.equal(report.counts.new, 1);
      assert.notEqual(idOf(report, "N1"), idOf(south, "N1"));
      assert.equal(await nameOf("location", idOf(south, "N1")), "South");
    });

    it("two workbook ticks are independent and a known page supports only its own heading", async () => {
      const was = await first();
      const pages = async (one: string, two: string): Promise<Sent> => ({
        file_name: "places.xlsx",
        file: await workbook({ One: one, Two: two }),
        sources: ["One", "Two"].map((sheet) => ({
          sheet,
          header_row: 1,
          mappings: [mappingOf("location", "Tag,Name")],
          continues: was.id,
          continues_file: "locations.csv",
          id_context: {},
        })),
      });
      const tick = (book: Sent, i: number, context: string) => ({
        ...book,
        sources: book.sources.map((s, j) =>
          j === i
            ? {
                ...s,
                confirmed_id_column: 0,
                id_context: { location: context },
              }
            : s,
        ),
      });
      const book = await pages("Tag,Name\nN1,Gate\n", "Tag,Name\nN2,Jetty\n");
      const one = await ask([book]);
      const half = tick(book, 0, one);
      const two = await ask([half]);
      assert.notEqual(one, two);
      assert.equal((await see([tick(half, 1, one)])).body.error, "bad_request");
      const both = tick(half, 1, two);
      assert.equal((await preview(both)).counts.new, 2);
      const shared = await pages(
        "Tag,Name\nL1,Kiln Hall\n",
        "Tag,Name\nN2,Jetty\n",
      );
      assert.equal(
        (await see([tick(shared, 1, two)])).body.error,
        "bad_request",
      );
      const right = tick(shared, 1, await ask([shared]));
      assert.deepEqual(results(await preview(right)), [
        ["L1", "no_change", null],
        ["N2", "new", null],
      ]);
      const other = await pages(
        "Tag,Name\nL1,Kiln Hall\n",
        "Key,Name\nN2,Jetty\n",
      );
      assert.equal((await see([other])).body.error, "no_shared_ids");
      assert.equal((await run(both)).counts.new, 2);
    });

    it("mixed kinds have independent heading origins, even on a shared ID column", async () => {
      const was = await first();
      const place = await run(
        sheet("location", "Plot,Title\nL1,Kiln Hall\nN2,Creek\n", {
          continues: was.id,
          confirmed_id_column: 0,
          file_name: "plots.csv",
        }),
      );
      const machine = await run(
        sheet("asset", "Unit,Name,Location\nA1,Coil press,L2\nA7,Shear,L2\n", {
          continues: was.id,
          confirmed_id_column: 0,
          file_name: "units.csv",
        }),
      );
      const mixed: Sent = {
        file_name: "combined.csv",
        file: Buffer.from(
          "Kind,Tag,Name,Location\nPlace,N3,Annex,\nMachine,A8,Lamp,N3\n",
        ).toString("base64"),
        sources: [
          {
            continues: was.id,
            continues_file: "locations.csv",
            id_context: {},
            sheet: null,
            header_row: 1,
            split: {
              column: 0,
              choices: [
                { value: "Place", kind: "location" },
                { value: "Machine", kind: "asset" },
              ],
            },
            mappings: [
              {
                kind: "location",
                identify: 1,
                columns: [null, null, "name", null],
              },
              {
                kind: "asset",
                identify: 1,
                columns: [null, null, "name", "location"],
              },
            ],
          },
        ],
      };
      const question = async (
        file: Sent,
        kind: Kind,
        heading: string,
        report: ImportReport,
      ) => {
        const { body } = await see([file]);
        assert.deepEqual(
          [body.kind, body.heading, body.previous],
          [
            kind,
            heading,
            {
              import: { id: report.id, number: report.number },
              file: report.file_name,
            },
          ],
        );
        return body.context as string;
      };
      const location = await question(mixed, "location", "Plot", place);
      const half = choose(mixed, {
        confirmed_id_column: 1,
        id_context: { location },
      });
      const asset = await question(half, "asset", "Unit", machine);
      assert.notEqual(location, asset);
      const done = await run(choose(half, { id_context: { location, asset } }));
      assert.equal(done.counts.new, 2);
      assert.equal(done.read_as?.[0]?.continues?.import.id, was.id);
      assert.equal(done.read_as?.[0]?.continues?.file, "locations.csv");
    });

    it("stale bytes, mapping, origin and prior heading cannot fall through to numeric confirmation", async () => {
      const was = await first();
      const file = choose(
        sheet("location", "Tag,Name,Other\nN1,Garden,Yard\n"),
        { continues: was.id, continues_file: "locations.csv" },
      );
      const yes = choose(file, {
        confirmed_id_column: 0,
        id_context: { location: await ask([file]) },
      });
      const { digest } = await preview(yes);
      for (const changed of [
        { ...yes, file_name: "copy.csv" },
        {
          ...yes,
          file: Buffer.from(
            "Tag,Name,Other\nL1,Bay,West\nN2,Field,East\n",
          ).toString("base64"),
        },
        choose(yes, { continues_file: "assets.csv" }),
        choose(yes, { continues_file: undefined }),
        choose(yes, {
          mappings: [
            { kind: "location", identify: 0, columns: [null, null, "name"] },
          ],
        }),
        choose(yes, {
          mappings: [
            { kind: "location", identify: 2, columns: [null, "name", null] },
          ],
          confirmed_id_column: 2,
        }),
      ]) {
        assert.notEqual((await see([changed])).status, 200);
        assert.notEqual((await confirm([changed], digest)).status, 201);
      }
      await run(
        sheet("location", "Code,Name\nL1,Kiln Hall\nN2,Creek\n", {
          continues: was.id,
          confirmed_id_column: 0,
          file_name: "later.csv",
        }),
      );
      const before = await database();
      assert.notEqual((await see([yes])).status, 200);
      assert.notEqual((await confirm([yes], digest)).status, 201);
      assert.notEqual(
        await ask([file], "Code"),
        yes.sources[0]?.id_context?.location,
      );
      assert.deepEqual(await database(), before);
    });
  });

  for (const kind of ["location", "asset"] as const)
    it(`${kind}s: refused, confirmed, previewed, then imported once`, async () => {
      const was = await first();
      const [one, two, three, nine] =
        kind === "asset" ? ["A1", "A2", "A3", "A9"] : ["L1", "L2", "L3", "L9"];
      await rename(kind, idOf(was, two), "Renamed by hand");
      const newer = (choice?: Choice) => sheet(kind, NEWER[kind], choice);
      const where = { source: `${kind}s.csv`, kind };
      const continues = was.id;
      await refused(
        [newer()],
        needed(
          asked(
            where.source,
            [kind],
            [
              from(
                was,
                where.source,
                ["assets.csv", "locations.csv"],
                ["location", "asset"],
                false,
              ),
            ],
          ),
        ),
      );
      await refused(
        [newer({ continues })],
        unconfirmed(where.source, kind, nine),
      );

      const files = [newer({ continues, confirmed_id_column: 0 })];
      const before = await database();
      const seen = await preview(...files);
      assert.deepEqual(await database(), before);
      assert.deepEqual(results(seen), [
        [one, "refreshed", "refreshed"],
        [two, "skipped", "edited"],
        [nine, "new", null],
      ]);
      assert.deepEqual(
        seen.missing.map((m) => m.source_id),
        [three],
      );

      const records = await total(kind);
      const { status, body } = await confirm(files, seen.digest);
      assert.equal(status, 201, JSON.stringify(body));
      const report = parseImportReport(body);
      assert.deepEqual(results(report), results(seen));
      assert.deepEqual(report.missing, seen.missing);
      assert.equal(await total(kind), records + 1);
      assert.equal(idOf(report, one), idOf(was, one));
      assert.match(await nameOf(kind, idOf(was, one)), / II$/);
      assert.equal(await nameOf(kind, idOf(was, two)), "Renamed by hand");

      // The report and the list say what was confirmed, and by whom.
      const { created_by } = (
        await h.pool.query(
          "SELECT created_by FROM import_batch WHERE id = $1",
          [report.id],
        )
      ).rows[0];
      assert.equal(created_by, h.admin);
      const list = parseImportBatches((await call(ada, "GET", imports())).body);
      const again = parseImportReport(
        (await call(ada, "GET", `${imports()}/${report.id}`)).body,
      );
      for (const batch of [report, again, list[0]]) {
        assert.equal(batch?.sources?.[0]?.continues, was.id);
        assert.equal(batch?.sources?.[0]?.confirmed_id_column, 0);
      }
      for (const source of list[1]?.sources ?? [])
        assert.ok(!("confirmed_id_column" in source));

      // Its source has used the new heading now: no answer is needed.
      const later = await preview(
        sheet(kind, NEWER[kind].replace(nine, `${nine}0`)),
      );
      assert.deepEqual(results(later).at(-1), [`${nine}0`, "new", null]);
      assert.deepEqual(results(later)[0], [one, "no_change", null]);
    });

  it("needs confirming again once the import that confirmed it is undone", async () => {
    const was = await first();
    const newer = (choice: Choice) =>
      sheet("asset", "Tag,Title,Stands at\nA1,Coil press,L2\nA9,Hoist,L2\n", {
        continues: was.id,
        ...choice,
      });
    const confirmed = await run(newer({ confirmed_id_column: 0 }));
    assert.equal((await preview(newer({}))).counts.no_change, 2);
    assert.equal((await (await undoing(confirmed))()).status, 200);
    await refused([newer({})], unconfirmed("assets.csv", "asset", "A9"));
  });

  describe("answers nothing else", () => {
    it("every other refusal of a file still wins", async () => {
      const halls = await run(sheet("location", HALLS));
      const was = await run(
        sheet(
          "asset",
          "ID,Name,Location,Nr\n1,Coil press,L2,7\n2,Coil pump,L2,1\n",
        ),
      );
      const where = { source: "assets.csv", kind: "asset" };
      const file = (csv: string, identify = 0, continues = was.id) =>
        sheet("asset", csv, {
          identify,
          continues,
          confirmed_id_column: identify,
        });
      await refused([file("Tag,Title,Stands at\n8,Saw,L2\n9,Hoist,L2\n")], {
        error: "no_shared_ids",
        batch: 2,
        ...where,
      });
      const error = "identified_by_other_column";
      // In each of these the "1" is a chance match.
      await refused(
        [file("ID,Name,Location,Nr\n1,Coil press,L2,7\n2,Coil pump,L2,1\n", 3)],
        { error, batch: 2, column: 0, ...where },
      );
      await refused(
        [file("Key,Title,Stands at,ID\n1,Coil pump,L2,2\n9,Saw,L2,3\n")],
        { error, batch: 2, column: 3, ...where },
      );
      await refused([file("Nr,Title,Stands at\n1,Coil pump,L2\n9,Saw,L2\n")], {
        error,
        batch: 2,
        column: null,
        heading: "ID",
        ...where,
      });
      // The import it names brought in no assets, but its system has them.
      const both =
        "Type,Tag,Title,Stands at\nPlace,L1,Kiln Hall,\nPlace,L9,Annex,\nMachine,1,Coil press,L2\nMachine,9,Saw,L2\n";
      const mixed = file(both, 1, halls.id);
      const named = await preview({
        ...mixed,
        sources: mixed.sources.map((s) => ({
          ...s,
          split: {
            column: 0,
            choices: [
              { value: "Place", kind: "location" },
              { value: "Machine", kind: "asset" },
            ],
          },
          mappings: [
            {
              kind: "location",
              identify: 1,
              columns: [null, null, "name", null],
            },
            ...s.mappings,
          ],
        })),
      });
      assert.deepEqual(results(named), [
        ["L1", "no_change", null],
        ["L9", "new", null],
        ["1", "no_change", null],
        ["9", "new", null],
      ]);
      const tagged = "Tag,Title,Stands at\n1,Coil press,L2\n9,Saw,L2\n";
      await refused(
        [
          sheet("asset", tagged, {
            identify: null,
            continues: was.id,
            confirmed_id_column: 0,
          }),
        ],
        { error: "needs_identifying_column", ...where },
      );
    });

    it("an import that came in without IDs still can't be continued", async () => {
      const was = await run(
        sheet("location", "Name,Ref\nHall,1\nBay,2\n", { identify: null }),
      );
      await refused(
        [
          sheet("location", "Title,Tag\nHall,1\nBay,2\n", {
            identify: 1,
            continues: was.id,
            confirmed_id_column: 1,
          }),
        ],
        {
          error: "imported_without_ids",
          batch: 1,
          source: "locations.csv",
          kind: "location",
        },
      );
    });

    it("a row's own error stays", async () => {
      const was = await first();
      const seen = await preview(
        sheet(
          "asset",
          "Tag,Title,Stands at\nA1,Coil press,L2\n,Lathe,L2\nA8,Saw,L7\nA9,,L2\nA9,Hoist,L2\nA7,Drill,L2\nA7,Grinder,L2\n",
          { continues: was.id, confirmed_id_column: 0 },
        ),
      );
      const same = await preview(
        sheet(
          "asset",
          "ID,Name,Location\nA1,Coil press,L2\n,Lathe,L2\nA8,Saw,L7\nA9,,L2\nA9,Hoist,L2\nA7,Drill,L2\nA7,Grinder,L2\n",
        ),
      );
      assert.deepEqual(seen.outcomes, same.outcomes);
      assert.ok(seen.counts.error >= 3, JSON.stringify(results(seen)));
    });
  });

  it("anything that isn't a column of the file, or has no import to go with, is a bad request", async () => {
    const was = await first();
    const send = (choice: object) => {
      const file = sheet("asset", NEWER.asset);
      return {
        ...file,
        sources: file.sources.map((s) => ({ ...s, ...choice })),
      };
    };
    const continues = was.id;
    for (const choice of [
      ...[null, -1, 0.5, 3, 1e21, "0", true, [0], {}].map((column) => ({
        continues,
        confirmed_id_column: column,
      })),
      { confirmed_id_column: 0 },
      { continues: null, confirmed_id_column: 0 },
      { continues: "import 1", confirmed_id_column: 0 },
      { continues: randomUUID(), confirmed_id_column: 0 },
    ])
      await refused([send(choice)], { error: "bad_request" }, 400);
    // The one-file request has no place for it.
    const { file, file_name, sources } = sheet("asset", NEWER.asset);
    const [mapping] = sources[0]?.mappings ?? [];
    const { status } = await call(ada, "POST", `${imports()}/preview`, {
      file,
      file_name,
      mapping,
      confirmed_id_column: 0,
    });
    assert.equal(status, 400);
  });

  it("counts only while it is the identifying column", async () => {
    const was = await first();
    const unsure = unconfirmed("assets.csv", "asset", "A9");
    const continues = was.id;
    for (const confirmed_id_column of [1, 2])
      await refused(
        [sheet("asset", NEWER.asset, { continues, confirmed_id_column })],
        unsure,
      );
    // The column moved, and the confirmation stayed where it was.
    const moved = "Title,Tag,Stands at\nCoil press,A1,L2\nHoist,A9,L2\n";
    const at = (confirmed_id_column: number) =>
      sheet("asset", moved, { identify: 1, continues, confirmed_id_column });
    await refused([at(0)], unsure);
    assert.equal((await preview(at(1))).counts.new, 1);
    // One left behind does no harm where none is needed.
    const known = await preview(
      sheet("asset", PUMPS, { continues, confirmed_id_column: 2 }),
    );
    assert.equal(known.counts.no_change, 3);
  });

  describe("covers its own file, sheet and column only", () => {
    const HALF = {
      a: "Tag,Title\nL1,Kiln Hall\nL8,Annex\n",
      b: "Tag,Title\nL2,Coil Bay\nL9,Yard\n",
    };

    it("not another file", async () => {
      const { id: continues } = await first();
      const files = (a: Choice, b: Choice) => [
        sheet("location", HALF.a, { continues, file_name: "a.csv", ...a }),
        sheet("location", HALF.b, { continues, file_name: "b.csv", ...b }),
      ];
      const yes = { confirmed_id_column: 0 };
      await refused(files(yes, {}), unconfirmed("b.csv", "location", "L9"));
      await refused(files({}, yes), unconfirmed("a.csv", "location", "L8"));
      assert.equal((await preview(...files(yes, yes))).counts.new, 2);
    });

    it("not another sheet", async () => {
      const { id: continues } = await first();
      const file = await workbook({ One: HALF.a, Two: HALF.b });
      const book = (one: Choice, two: Choice): Sent => ({
        file_name: "book.xlsx",
        file,
        sources: Object.entries({ One: one, Two: two }).map(
          ([name, choice]) => ({
            sheet: name,
            header_row: 1,
            mappings: [mappingOf("location", HALF.a)],
            continues,
            ...choice,
          }),
        ),
      });
      const yes = { confirmed_id_column: 0 };
      await refused(
        [book(yes, {})],
        unconfirmed("book.xlsx › Two", "location", "L9"),
      );
      await refused(
        [book({}, yes)],
        unconfirmed("book.xlsx › One", "location", "L8"),
      );
      assert.equal((await preview(book(yes, yes))).counts.new, 2);
    });

    it("not another kind, unless the same column identifies both", async () => {
      const { id: continues } = await first();
      const csv =
        "Type,Tag,Key,Title,Stands at\nPlace,L1,,Kiln Hall,\nPlace,L9,,Annex,\nMachine,A1,A1,Coil press,L2\nMachine,A9,A9,Hoist,L2\n";
      const mixed = (
        asset: number,
        confirmed_id_column?: number,
        machines: "asset" | "left_out" = "asset",
      ): Sent => ({
        file_name: "mixed.csv",
        file: Buffer.from(csv).toString("base64"),
        sources: [
          {
            sheet: null,
            header_row: 1,
            split: {
              column: 0,
              choices: [
                { value: "Place", kind: "location" },
                { value: "Machine", kind: machines },
              ],
            },
            mappings: [
              {
                kind: "location",
                identify: 1,
                columns: [null, null, null, "name", null],
              },
              ...(machines === "asset"
                ? [
                    {
                      kind: "asset" as const,
                      identify: asset,
                      columns: [
                        null,
                        null,
                        null,
                        "name",
                        "location",
                      ] as (ImportField | null)[],
                    },
                  ]
                : []),
            ],
            continues,
            ...(confirmed_id_column === undefined
              ? {}
              : { confirmed_id_column }),
          },
        ],
      });
      const place = unconfirmed("mixed.csv", "location", "L9");
      const machine = unconfirmed("mixed.csv", "asset", "A9");
      await refused([mixed(1)], place);
      assert.equal((await preview(mixed(1, 1))).counts.new, 2);
      await refused([mixed(2, 1)], machine);
      await refused([mixed(2, 2)], place);
      // Two columns take two imports: the places, then all of it.
      const places = await run(mixed(2, 1, "left_out"));
      assert.equal(places.counts.new, 1);
      const rest = await run(mixed(2, 2));
      assert.deepEqual(results(rest), [
        ["L1", "no_change", null],
        ["L9", "no_change", null],
        ["A1", "no_change", null],
        ["A9", "new", null],
      ]);
      assert.deepEqual([await total("location"), await total("asset")], [4, 4]);
    });
  });

  describe("needs a number its source knows, from a file with the same ID column", () => {
    const yes = { confirmed_id_column: 0 };
    const page = (file_name: string, csv: string, choice: Choice) =>
      sheet("location", csv, { file_name, ...choice });
    const noneShared = (source: string, batch = 1) => ({
      error: "no_shared_ids",
      batch,
      source,
      kind: "location",
    });
    const SHARES = "L1,Kiln Hall\nL2,Coil Bay\n";
    const NEW = "N1,Annex\nN2,Yard\n";

    it("another file's numbers don't speak for it, in either order", async () => {
      const { id: continues } = await first();
      const known = page("a.csv", `ID,Name\n${SHARES}`, { continues });
      const renamed = page("a.csv", `Tag,Title\n${SHARES}`, {
        continues,
        ...yes,
      });
      const more = page("a.csv", `Tag,Title\n${SHARES}L8,Dock 2\n`, {
        continues,
      });
      for (const a of [known, renamed, more])
        for (const choice of [yes, {}]) {
          const b = page("b.csv", `Nr,Title\n${NEW}`, { continues, ...choice });
          await refused([a, b], noneShared("b.csv"));
          await refused([b, a], noneShared("b.csv"));
        }
    });

    it("nor do another sheet's", async () => {
      const { id: continues } = await first();
      const file = await workbook({
        One: `ID,Name\n${SHARES}`,
        Two: `Nr,Title\n${NEW}`,
      });
      const one = { sheet: "One" };
      for (const choice of [yes, {}]) {
        const two = { sheet: "Two", ...choice };
        for (const sheets of [
          [one, two],
          [two, one],
        ])
          await refused(
            [
              {
                file_name: "book.xlsx",
                file,
                sources: sheets.map((s) => ({
                  header_row: 1,
                  mappings: [mappingOf("location", "ID,Name")],
                  continues,
                  ...s,
                })),
              },
            ],
            noneShared("book.xlsx › Two"),
          );
      }
    });

    it("nor do those of a file that continues another source", async () => {
      const was = await first();
      const other = await run(
        sheet("location", "Key,Title\nK1,Tank Farm\n", { continues: null }),
      );
      const a = page("a.csv", `Tag,Title\n${SHARES}`, {
        continues: was.id,
        ...yes,
      });
      const b = page("b.csv", `Tag,Title\n${NEW}`, {
        continues: other.id,
        ...yes,
      });
      await refused([a, b], noneShared("b.csv", 2));
      await refused([b, a], noneShared("b.csv", 2));
    });

    describe("not a number only another source gave", () => {
      /** Two sources: X has L1 to L3, and Y its own 1 and 2. */
      const sources = async () => {
        const x = await first();
        const y = await run(
          sheet("location", "Key,Title\n1,Tank Farm\n2,Gate\n", {
            continues: null,
          }),
        );
        return { x, y };
      };
      const a = ({ id: continues }: ImportReport) =>
        page("a.csv", `ID,Name\n${SHARES}`, { continues });
      const b = (rows: string, continues: string, choice: Choice) =>
        page("b.csv", `Nr,Title\n${rows}`, { continues, ...choice });
      const orders = (one: Sent, two: Sent) => [
        [one, two],
        [two, one],
      ];

      it("so a file that holds nothing else is refused", async () => {
        const { x } = await sources();
        for (const choice of [yes, {}])
          for (const files of orders(
            a(x),
            b("1,Tank Farm\n2,Gate\n3,Annex\n", x.id, choice),
          ))
            await refused(files, noneShared("b.csv"));
      });

      it("nor one that two other sources gave", async () => {
        const { x } = await sources();
        await run(
          sheet("location", "Code,Title\n1,Boiler House\n", {
            continues: null,
          }),
        );
        for (const choice of [yes, {}])
          for (const files of orders(
            a(x),
            b("1,Tank Farm\n3,Annex\n", x.id, choice),
          ))
            await refused(files, noneShared("b.csv"));
      });

      it("nor one from the source of a file beside it", async () => {
        const { x, y } = await sources();
        for (const choice of [yes, {}])
          for (const files of orders(
            a(x),
            b("L1,Kiln Hall\nN1,Annex\n", y.id, choice),
          ))
            await refused(files, noneShared("b.csv", 2));
      });

      it("beside a shared number and a new one, it is unknown until confirmed, then new, as alone", async () => {
        const { x, y } = await sources();
        const rows = "L1,Kiln Hall\n1,Tank Farm II\n2,Gate\nN9,Annex\n";
        for (const files of orders(a(x), b(rows, x.id, {})))
          await refused(files, unconfirmed("b.csv", "location", "1"));
        const sent = orders(a(x), b(rows, x.id, yes));
        for (const files of sent)
          assert.deepEqual(results(await preview(...files)), [
            ["L1", "no_change", null],
            ["L2", "no_change", null],
            ["1", "new", null],
            ["2", "new", null],
            ["N9", "new", null],
          ]);
        assert.equal((await preview(b(rows, x.id, yes))).counts.new, 3);
        const was = await total("location");
        const report = await run(...(sent[0] ?? []));
        assert.equal(report.counts.new, 3);
        assert.equal(await total("location"), was + 3);
        assert.equal(await nameOf("location", idOf(y, "1")), "Tank Farm");
      });

      it("beside a shared number alone, it still needs the confirmation", async () => {
        const { x } = await sources();
        const rows = "L1,Kiln Hall\n1,Tank Farm\n2,Gate\n";
        for (const files of orders(a(x), b(rows, x.id, {})))
          await refused(files, unconfirmed("b.csv", "location", "1"));
        for (const files of [
          ...orders(a(x), b(rows, x.id, yes)),
          [b(rows, x.id, yes)],
        ])
          assert.equal((await preview(...files)).counts.new, 2);
      });
    });

    it("a second page of the same renamed export can be all new, once each page is confirmed", async () => {
      const { id: continues } = await first();
      const pages = (one: Choice, two: Choice) => [
        page("page-1.csv", `Tag,Title\n${SHARES}`, { continues, ...one }),
        page("page-2.csv", `Tag,Title\n${NEW}`, { continues, ...two }),
      ];
      for (const files of [pages(yes, {}), pages(yes, {}).reverse()])
        await refused(files, unconfirmed("page-2.csv", "location", "N1"));
      const files = pages(yes, yes);
      assert.equal((await preview(...files.toReversed())).counts.new, 2);
      const report = await run(...files);
      assert.deepEqual(results(report), [
        ["L1", "no_change", null],
        ["L2", "no_change", null],
        ["N1", "new", null],
        ["N2", "new", null],
      ]);
      assert.equal(await total("location"), 5);
      const again = await preview(...pages({}, {}));
      assert.deepEqual([again.counts.new, again.counts.no_change], [0, 4]);
    });

    it("a page under a heading the source has used can be all new, as before", async () => {
      const { id: continues } = await first();
      for (const choice of [{ continues }, {}]) {
        const files = [
          page("page-1.csv", `ID,Name\n${SHARES}`, choice),
          page("page-2.csv", `ID,Name\n${NEW}`, choice),
        ];
        for (const sent of [files, files.toReversed()]) {
          const { counts } = await preview(...sent);
          assert.deepEqual([counts.new, counts.no_change], [2, 2]);
        }
      }
    });

    it("a known number it holds itself is its own, though another file holds it too", async () => {
      const { id: continues } = await first();
      const files = (choice: Choice) => [
        page("a.csv", `ID,Name\n${SHARES}`, { continues }),
        page("b.csv", "Nr,Title\nL1,Kiln Hall\nN1,Annex\n", {
          continues,
          ...choice,
        }),
      ];
      for (const sent of [files({}), files({}).reverse()])
        await refused(sent, unconfirmed("b.csv", "location", "N1"));
      const seen = await preview(...files(yes));
      assert.deepEqual(results(seen), [
        ["L1", "no_change", null],
        ["L2", "no_change", null],
        ["N1", "new", null],
      ]);
      assert.deepEqual(
        seen.outcomes[0]?.origins?.map((o) => o.source),
        ["a.csv", "b.csv"],
      );
    });
  });

  describe("the digest covers it", () => {
    /** Confirms other files under the preview of the first, and expects nothing written. */
    async function swapped(
      seen: Sent[],
      sent: Sent[],
      error: string,
      what: string,
    ) {
      const { digest } = await preview(...seen);
      const was = await database();
      const { status, body } = await confirm(sent, digest);
      assert.deepEqual([status, body.error], [409, error], what);
      assert.deepEqual(await database(), was, what);
      if (error === "preview_changed")
        assert.notEqual((await preview(...sent)).digest, digest, what);
    }

    it("where it is needed", async () => {
      const { id: continues } = await first();
      const yes = { continues, confirmed_id_column: 0 };
      const file = (choice: Choice, csv = NEWER.asset) =>
        sheet("asset", csv, choice);
      const seen = [file(yes)];
      await swapped(
        seen,
        [file({ continues })],
        "identifier_unconfirmed",
        "dropped",
      );
      await swapped(
        seen,
        [file({ continues, confirmed_id_column: 1 })],
        "identifier_unconfirmed",
        "changed",
      );
      await swapped(
        seen,
        [file(yes, NEWER.asset.replace("Hoist", "Saw"))],
        "preview_changed",
        "another file",
      );
      await swapped(
        seen,
        [
          sheet("asset", NEWER.asset, {
            ...yes,
            file_name: "others.csv",
          }),
        ],
        "preview_changed",
        "another file name",
      );
      const [only] = seen;
      assert.ok(only);
      const unmapped = {
        ...only,
        sources: only.sources.map((s) => ({
          ...s,
          mappings: s.mappings.map((m) => ({
            ...m,
            identify: 1,
            columns: ["name", null, "location"] as (ImportField | null)[],
          })),
        })),
      };
      await swapped(
        seen,
        [unmapped],
        "no_shared_ids",
        "another identifying column",
      );
      await swapped(
        [file(yes, `Tag,Title,Stands at\n${NEWER.asset}`)],
        [
          file(
            { ...yes, header_row: 2 },
            `Tag,Title,Stands at\n${NEWER.asset}`,
          ),
        ],
        "preview_changed",
        "another header row",
      );
      const two = (a: Choice, b: Choice) => [
        sheet("location", "Tag,Title\nL1,Kiln Hall\nL8,Annex\n", {
          continues,
          file_name: "a.csv",
          ...a,
        }),
        sheet("location", "Tag,Title\nL1,Kiln Hall\nL2,Coil Bay\n", {
          continues,
          file_name: "b.csv",
          ...b,
        }),
      ];
      await swapped(
        two({ confirmed_id_column: 0 }, {}),
        two({}, { confirmed_id_column: 0 }),
        "identifier_unconfirmed",
        "carried to another file",
      );
    });

    it("where nothing else would tell the two apart", async () => {
      const was = await first();
      const second = await run(
        sheet("asset", PUMPS.replace("A3,Quench fan,L1\n", "A4,Saw,L1\n"), {
          continues: was.id,
        }),
      );
      // Every number is known, so each of these has a preview of its own.
      const known = "Tag,Title,Stands at\nA1,Coil press II,L2\n";
      const file = (choice: Choice, name = "a.csv") =>
        sheet("asset", known, {
          continues: was.id,
          file_name: name,
          ...choice,
        });
      const yes = { confirmed_id_column: 0 };
      const change = (seen: Sent[], sent: Sent[], what: string) =>
        swapped(seen, sent, "preview_changed", what);
      await change([file(yes)], [file({})], "dropped");
      await change([file({})], [file(yes)], "added");
      await change([file(yes)], [file({ confirmed_id_column: 2 })], "changed");
      await change(
        [file(yes)],
        [file({ ...yes, continues: second.id })],
        "another import",
      );
      await change(
        [file(yes), file({}, "b.csv")],
        [file({}), file(yes, "b.csv")],
        "carried to another file",
      );

      const book = await workbook({ One: known, Two: known });
      const one = (name: string): Sent => ({
        file_name: "book.xlsx",
        file: book,
        sources: [
          {
            sheet: name,
            header_row: 1,
            mappings: [mappingOf("asset", known)],
            continues: was.id,
            ...yes,
          },
        ],
      });
      await change([one("One")], [one("Two")], "another sheet");
      const [only] = [file(yes)];
      const fewer = {
        ...only,
        sources: only.sources.map((s) => ({
          ...s,
          mappings: s.mappings.map((m) => ({
            ...m,
            columns: [null, "name", null] as (ImportField | null)[],
          })),
        })),
      };
      await change([only], [fewer], "another mapping");
    });
  });

  describe("when Hum changes before it is confirmed", () => {
    async function ready() {
      const was = await first();
      const files = [
        sheet("asset", NEWER.asset, {
          continues: was.id,
          confirmed_id_column: 0,
        }),
      ];
      return { was, files, digest: (await preview(...files)).digest };
    }
    /** Holds the site's import lock while each call in turn queues for it, then lets them through in order. */
    async function inTurn<T>(...calls: (() => Promise<T>)[]): Promise<T[]> {
      const client = await h.pool.connect();
      const sent: Promise<T>[] = [];
      try {
        await client.query("BEGIN");
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtextextended('import:' || $1::text, 0))",
          [site],
        );
        for (const send of calls) {
          sent.push(send());
          for (let i = 0; ; i++) {
            const held = await count(
              h.pool,
              `SELECT count(*) AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted
               AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
            );
            if (held === sent.length) break;
            assert.ok(i < 400, "the call waits for the lock");
            await new Promise((done) => setTimeout(done, 10));
          }
        }
      } finally {
        await client.query("COMMIT");
        client.release();
      }
      return Promise.all(sent);
    }

    it("another import first: it shows the new preview", async () => {
      const { was, files, digest } = await ready();
      const other = [
        sheet("asset", "ID,Name,Location\nA1,Coil press,L2\nA9,Hoist,L2\n", {
          continues: was.id,
        }),
      ];
      const theirs = await preview(...other);
      const [won, lost] = await inTurn(
        () => confirm(other, theirs.digest),
        () => confirm(files, digest),
      );
      assert.equal(won?.status, 201, JSON.stringify(won?.body));
      assert.deepEqual(
        [lost?.status, lost?.body.error],
        [409, "preview_changed"],
      );
      assert.deepEqual(results(parseImportPreview(lost?.body.preview)).at(-1), [
        "A9",
        "no_change",
        null,
      ]);
      assert.deepEqual(
        [await total("asset"), await total("import_batch")],
        [4, 2],
      );
    });

    it("the same confirmed import sent under two ids: one is written", async () => {
      const { files, digest } = await ready();
      const [won, lost] = await inTurn(
        () => confirm(files, digest),
        () => confirm(files, digest),
      );
      assert.equal(won?.status, 201);
      assert.deepEqual(
        [lost?.status, lost?.body.error],
        [409, "preview_changed"],
      );
      assert.deepEqual(
        [await total("asset"), await total("import_batch")],
        [4, 2],
      );
    });

    it("the import it continues undone first: nothing is written", async () => {
      const { was, files, digest } = await ready();
      const undo = await undoing(was);
      const [undone, lost] = await inTurn(undo, () => confirm(files, digest));
      assert.equal(undone?.status, 200, JSON.stringify(undone?.body));
      assert.deepEqual(
        [lost?.status, lost?.body],
        [409, needed(asked("assets.csv", ["asset"], []))],
      );
      assert.equal(await total("import_batch"), 1);
      assert.equal(
        await count(
          h.pool,
          "SELECT count(*) AS n FROM asset WHERE site_id = $1 AND deleted_at IS NULL",
          [site],
        ),
        0,
      );
    });

    it("an edit under way to a record it would refresh finishes first, and stays", async () => {
      const { was, files, digest } = await ready();
      const press = idOf(was, "A1");
      let sent: ReturnType<typeof confirm> | undefined;
      await withActor(h.pool, h.admin, async (tx) => {
        await updateRecord(tx, "asset", press, { name: "Bay press" });
        sent = confirm(files, digest);
        for (let i = 0; ; i++) {
          const held = await count(
            h.pool,
            `SELECT count(*) AS n FROM pg_stat_activity
             WHERE datname = current_database() AND wait_event_type = 'Lock'`,
          );
          if (held > 0) break;
          assert.ok(i < 400, "the import waits for the edit");
          await new Promise((done) => setTimeout(done, 10));
        }
      });
      const lost = await sent;
      assert.deepEqual(
        [lost?.status, lost?.body.error],
        [409, "preview_changed"],
      );
      assert.deepEqual(results(parseImportPreview(lost?.body.preview))[0], [
        "A1",
        "skipped",
        "edited",
      ]);
      assert.equal(await nameOf("asset", press), "Bay press");
      assert.deepEqual(
        [await total("asset"), await total("import_batch")],
        [3, 1],
      );
    });

    it("sent twice at once and once more later, it writes once and says the same", async () => {
      const { files, digest } = await ready();
      const id = randomUUID();
      const both = await Promise.all([
        confirm(files, digest, id),
        confirm(files, digest, id),
      ]);
      const was = await database();
      const late = await confirm(files, digest, id);
      for (const { status, body } of [...both, late]) {
        assert.equal(status, 201);
        assert.deepEqual(body, both[0]?.body);
      }
      assert.deepEqual(await database(), was);
      assert.deepEqual(
        [await total("asset"), await total("import_batch")],
        [4, 2],
      );
    });
  });

  it("only an Admin of the site can confirm it, and only against that site's imports", async () => {
    const person = await h.person(`Mona ${randomUUID().slice(0, 6)}`);
    const mona = h.bearer((await h.signIn(person)).token);
    const elsewhere = await first();
    const theirs = site;
    site = (await h.createSite("Mona's plant", [person], ["Manager"])).id;
    const mine = await first();
    const files = (continues: string, choice: Choice = {}) => [
      sheet("asset", NEWER.asset, { continues, ...choice }),
    ];
    const yes = { confirmed_id_column: 0 };
    for (const choice of [{}, yes]) {
      await refused(
        files(mine.id, choice),
        { error: "role_refused" },
        403,
        mona,
      );
      await refused(files(elsewhere.id, choice), { error: "bad_request" }, 400);
    }
    site = theirs;
    for (const choice of [{}, yes])
      await refused(
        files(elsewhere.id, choice),
        { error: "not_found" },
        404,
        mona,
      );
  });

  it("saved import choices never keep it", async () => {
    const { id: continues } = await first();
    const files = [
      sheet("asset", NEWER.asset, { continues, confirmed_id_column: 0 }),
    ];
    const name = `Pumps ${randomUUID().slice(0, 8)}`;
    const { digest } = await preview(...files);
    const sent = await call(ada, "POST", imports(), {
      files,
      id: randomUUID(),
      digest,
      save: [{ sources: ["assets.csv"], name }],
    });
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    const { rows } = await h.pool.query(
      "SELECT to_jsonb(m)::text AS row FROM import_matches m WHERE name = $1",
      [name],
    );
    assert.equal(rows.length, 1);
    assert.doesNotMatch(rows[0].row, /confirmed_id_column|continues/);

    // The same choices at the company's next plant need a confirmation of their own.
    site = await newSite();
    const other = await first();
    const path = `/api/sites/${site}/import-matches`;
    const set = parseSavedMatches((await call(ada, "GET", path)).body).find(
      (s) => s.name === name,
    );
    assert.ok(set);
    const { mappings, split } = set;
    const [upload] = files;
    assert.ok(upload);
    await refused(
      [
        {
          ...upload,
          sources: [
            {
              sheet: null,
              header_row: 1,
              mappings,
              ...(split ? { split } : {}),
              continues: other.id,
            },
          ],
        },
      ],
      unconfirmed("assets.csv", "asset", "A9"),
    );
  });
});
