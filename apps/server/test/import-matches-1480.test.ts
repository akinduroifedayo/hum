import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { createRecord, withActor } from "@hum/db";
import {
  type ColumnRule,
  type ImportField,
  type ImportMapping,
  type ImportPreview,
  type ImportReport,
  MAX_IMPORT_BYTES,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
  parseSavedMatches,
  type SavedMatches,
  type SaveMatches,
} from "@hum/session";
import { asked, from, needed, takingSuggestions } from "./import-answers.ts";
import { type SyncHarness, startSyncHarness } from "./sync-harness.ts";

type Headers = Record<string, string>;
type Kind = "asset" | "location";
type Field = ImportField | null;
type Answered = { status: number; body: unknown };

/** One CSV as a set of one, with the columns, the identifying column and the values confirmed for it. */
function file(
  kind: Kind,
  csv: string,
  columns: Field[],
  {
    identify = 0 as number | null,
    rules = undefined as ColumnRule[] | undefined,
    name = `${kind}s.csv`,
  } = {},
) {
  const mapping: ImportMapping = {
    kind,
    columns,
    identify,
    ...(rules && { rules }),
  };
  return {
    file_name: name,
    file: Buffer.from(csv).toString("base64"),
    sources: [{ sheet: null, header_row: 1, mappings: [mapping] }],
  };
}
type Upload = Omit<ReturnType<typeof file>, "sources"> & { sources: object[] };

/** The same CSV, said to continue an import, or with null to be a source of its own. */
const answer = (upload: Upload, continues: string | null): Upload => ({
  ...upload,
  sources: upload.sources.map((s) => ({ ...s, continues })),
});

const errorOf = ({ body }: Answered) =>
  typeof body === "object" && body !== null && "error" in body
    ? body.error
    : null;

describe("confirmed values and saved matches (#1480)", () => {
  let h: SyncHarness;
  let ada: Headers;
  let site: string;

  async function call(
    method: string,
    path: string,
    body?: unknown,
    headers = ada,
  ): Promise<Answered> {
    const res = await h.app.request(`http://hum.test${path}`, {
      method,
      headers: { "content-type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  }
  const imports = () => `/api/sites/${site}/imports`;
  const matches = () => `/api/sites/${site}/import-matches`;
  const ask = (files: Upload[]) =>
    call("POST", `${imports()}/preview`, { files });

  const answers = takingSuggestions(({ files }) => ask(files as Upload[]));
  async function preview(...files: Upload[]): Promise<ImportPreview> {
    const res = await answers.preview({ files });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return parseImportPreview(res.body);
  }
  const confirm = (
    files: Upload[],
    { digest }: { digest: string },
    save?: SaveMatches[],
  ) =>
    call("POST", imports(), {
      ...answers.sent({ files }),
      id: randomUUID(),
      digest,
      ...(save && { save }),
    });
  async function run(
    files: Upload[],
    save?: SaveMatches[],
  ): Promise<ImportReport> {
    const res = await confirm(files, await preview(...files), save);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return parseImportReport(res.body);
  }
  async function savedSets(): Promise<SavedMatches[]> {
    return parseSavedMatches((await call("GET", matches())).body);
  }
  async function saved(name: string): Promise<SavedMatches> {
    const set = (await savedSets()).find((s) => s.name === name);
    assert.ok(set, name);
    return set;
  }
  const atSite = async (table: Kind | "import_batch") =>
    (
      await h.pool.query(
        `SELECT * FROM ${table} WHERE site_id = $1 AND deleted_at IS NULL`,
        [site],
      )
    ).rows;
  const unique = (name: string) => `${name} ${randomUUID().slice(0, 8)}`;

  before(async () => {
    h = await startSyncHarness();
    ada = h.bearer((await h.signIn(h.admin)).token);
  });
  after(() => h.close());
  beforeEach(async () => {
    site = (await h.createSite(unique("Plant"), [])).id;
  });

  it("accepts a near-limit CSV with over 64 KiB of confirmed values and still checks the file itself", async () => {
    const values = Array.from({ length: 2000 }, (_, i) => ({
      from: `Equipment room ${i}`,
      to: `Room ${i}`,
    }));
    const csv = (
      "ID,Name,Location Name,Extra\n" +
      values.map(({ from }, i) => `${i},Fan,${from},`).join("\n")
    ).padEnd(MAX_IMPORT_BYTES, "x");
    const rules = [{ column: 2, matches: values }];
    assert.ok(JSON.stringify(rules).length > 64 * 1024);
    const send = (text: string) =>
      file("asset", text, [null, "name", "location", null], { rules });
    assert.equal((await preview(send(csv))).outcomes.length, 2000);
    assert.deepEqual((await ask([send(`${csv}x`)])).body, {
      error: "file",
      problem: "too_large",
    });
  });

  it("applies confirmed values, counts what is left out and audits the Admin's exact choices", async () => {
    const rules = [
      {
        column: 3,
        matches: [
          { from: "Yard", to: "North" },
          { from: "Gone", to: null },
        ],
      },
    ];
    const columns: Field[] = [null, "name", null, "parent"];
    const send = file(
      "location",
      "ID,,Area,Area\n1,North,,\n2,East,,Yard\n3,West,,Gone\n3,West,,Gone\n4,South,,New",
      columns,
      { rules },
    );
    const seen = await preview(send);
    assert.deepEqual(seen.counts, {
      new: 2,
      left_out: 1,
      error: 1,
      refreshed: 0,
      no_change: 0,
      skipped: 0,
    });
    assert.deepEqual(seen.outcomes[2]?.reason, {
      code: "left_out",
      value: "Gone",
    });
    assert.equal(seen.outcomes[3]?.reason?.code, "unplaced");
    const unmatched = file(
      "location",
      Buffer.from(send.file, "base64").toString(),
      columns,
      { rules: [] },
    );
    assert.equal(
      errorOf(await confirm([unmatched], seen)),
      "preview_changed",
      "other values under the same digest",
    );

    const name = unique("Yard layout");
    const report = await run([send], [{ sources: ["locations.csv"], name }]);
    assert.deepEqual(report.counts, seen.counts);
    const mapping = { kind: "location", columns, identify: 0, rules };
    const set = await saved(name);
    assert.deepEqual(set.mappings, [mapping]);
    assert.deepEqual(set.headers, ["ID", "", "Area", "Area"]);
    const audit = (
      await h.pool.query(
        "SELECT created_by, after_value FROM audit_entry WHERE table_name = 'import_batch' AND record_id = $1",
        [report.id],
      )
    ).rows[0];
    assert.equal(audit.created_by, h.admin);
    assert.deepEqual(audit.after_value.sources[0].mapping, mapping);

    const next = file(
      "location",
      "ID,,Area,Area\n5,Door,,Yard",
      set.mappings[0]?.columns ?? [],
      { rules: set.mappings[0]?.rules },
    );
    const later = await preview(next);
    assert.equal(later.outcomes[0]?.parent, "North");
    const taken = await confirm([next], later, [
      { sources: ["locations.csv"], name: name.toUpperCase() },
    ]);
    assert.equal(taken.status, 409);
    assert.deepEqual(taken.body, {
      error: "matches_taken",
      name: name.toUpperCase(),
    });
    assert.equal((await atSite("location")).length, 2);
    await run(
      [next],
      [
        {
          sources: ["locations.csv"],
          name,
          update: { id: set.id, version: set.version },
        },
      ],
    );
    let current = await saved(name);
    for (const to of [unique("North layout"), null]) {
      assert.equal(
        (
          await call("POST", matches(), {
            id: set.id,
            version: current.version,
            name: to,
          })
        ).status,
        200,
      );
      if (to) current = await saved(to);
    }
    assert.ok(!(await savedSets()).some(({ id }) => id === set.id));
    assert.equal((await atSite("location")).length, 3);
  });

  it("puts a child under what is already in Hum, but not under a new record left out", async () => {
    const columns: Field[] = [null, "name", "parent", "make"];
    const rules = [{ column: 3, matches: [{ from: "Sold", to: null }] }];
    await run([file("location", "ID,Name\nL1,Dock", [null, "name"])]);
    const heads = "ID,Name,Parent,Location\n";
    const place: Field[] = [null, "name", "parent", "location"];
    await run([file("asset", `${heads}A1,Press,,Dock`, place)]);
    const seen = await preview(
      file(
        "asset",
        "ID,Name,Parent,Make\nA1,Press,,Sold\nA2,Ram,A1,\nA3,Lathe,,Sold\nA4,Chuck,A3,",
        columns,
        { rules },
      ),
    );
    assert.deepEqual(
      seen.outcomes.map((o) => [o.result, o.reason?.code ?? null, o.parent]),
      [
        ["left_out", "left_out", null],
        ["new", null, "Press"],
        ["left_out", "left_out", null],
        ["error", "parent_error", null],
      ],
    );
    const last = seen.outcomes[3]?.reason;
    assert.equal(last?.code === "parent_error" && last.left_out, "Lathe");
  });

  it("names the location left out by value when an asset in another file needs it", async () => {
    const seen = await preview(
      file("location", "ID,Yard\nL81,Pine Yard", [null, "name"], {
        rules: [{ column: 1, matches: [{ from: "Pine Yard", to: null }] }],
      }),
      file("asset", "ID,Name,Home\nX81,Lathe,L81", [null, "name", "location"]),
    );
    const asset = seen.outcomes.find((o) => o.kind === "asset");
    assert.equal(asset?.result, "error");
    assert.deepEqual(asset?.reason, {
      code: "parent_error",
      parent: { by: "source", value: "L81" },
      value: "L81",
      left_out: "Pine Yard",
    });
  });

  it("applies the date order to every asset and leaves impossible dates in the error cells", async () => {
    const { id } = await run([
      file("location", "ID,Name\n1,Coil Bay", [null, "name"]),
    ]);
    const send = (order: "day" | "month" | null) =>
      file(
        "asset",
        "ID,Name,Location Name,Date\n1,Fan,Bay,03/04/2026\n2,Belt,Bay,31/02/2026\n3,Gear,Bay,03/04/2026\n4,Pump,Bay,",
        [null, "name", "location", "installed_on"],
        {
          rules: [
            { column: 2, matches: [{ from: "Bay", to: "Coil Bay" }] },
            { column: 3, order },
          ],
        },
      );
    assert.equal((await preview(send(null))).counts.error, 3);
    const day = await preview(send("day"));
    assert.equal(
      errorOf(await confirm([answer(send("month"), id)], day)),
      "preview_changed",
    );
    const report = await run([send("day")]);
    assert.equal(report.counts.new, 3);
    assert.equal(report.outcomes[1]?.cells?.[0]?.[3], "31/02/2026");
    assert.deepEqual(
      (
        await h.pool.query(
          "SELECT installed_on::text FROM asset WHERE site_id = $1 ORDER BY name",
          [site],
        )
      ).rows.map((r) => r.installed_on),
      ["2026-04-03", "2026-04-03", null],
    );
  });

  it("each file keeps its own values, and files of one layout are saved as one set", async () => {
    const rooms = (name: string, csv: string, from: string) =>
      file("location", `ID,Name,Area\n${csv}`, [null, "name", "parent"], {
        name,
        rules: [{ column: 2, matches: [{ from, to: "Hall" }] }],
      });
    const files = [
      rooms("a.csv", "1,Hall,\n2,Bay,H", "H"),
      rooms("b.csv", "3,Dock,Hl", "Hl"),
      file("asset", "No,Title,Where\nA1,Fan,Bay", [null, "name", "location"], {
        name: "c.csv",
      }),
    ];
    const name = unique("Rooms");
    const other = unique("Machines");
    const report = await run(files, [
      { sources: ["a.csv", "b.csv"], name },
      { sources: ["c.csv"], name: other },
    ]);
    assert.equal(report.counts.new, 4);
    assert.deepEqual(
      report.sources?.map((s) => s.mapping?.rules?.length ?? 0),
      [1, 1, 0],
    );
    assert.deepEqual((await saved(name)).mappings[0]?.rules, [
      {
        column: 2,
        matches: [
          { from: "H", to: "Hall" },
          { from: "Hl", to: "Hall" },
        ],
      },
    ]);
    assert.equal((await saved(other)).mappings[0]?.kind, "asset");
  });

  it("a refused name saves no set and imports nothing, even after another set of the same import", async () => {
    const first = unique("First");
    const used = unique("Used");
    await run(
      [file("location", "ID,Name\n1,Hall", [null, "name"])],
      [{ sources: ["locations.csv"], name: used }],
    );
    const before = (await savedSets()).length;
    const again = [
      file("location", "ID,Name\n3,Yard", [null, "name"], { name: "a.csv" }),
      file("location", "No,Name\n4,Dock", [null, "name"], { name: "b.csv" }),
    ].map((upload) => answer(upload, null));
    const res = await confirm(again, await preview(...again), [
      { sources: ["a.csv"], name: first },
      { sources: ["b.csv"], name: used },
    ]);
    assert.deepEqual(res.body, { error: "matches_taken", name: used });
    assert.equal((await savedSets()).length, before);
    assert.equal((await atSite("location")).length, 1);
    assert.equal((await atSite("import_batch")).length, 1);
  });

  describe("a set changed since the import was opened", () => {
    const rooms = (id: string, to: string) =>
      file(
        "location",
        `ID,Name,Parent\n${id},Room ${id},Old`,
        [null, "name", "parent"],
        {
          rules: [{ column: 2, matches: [{ from: "Old", to }] }],
        },
      );
    const update = ({ name, id, version }: SavedMatches): SaveMatches[] => [
      { sources: ["locations.csv"], name, update: { id, version } },
    ];
    const targets = ({ mappings }: SavedMatches) => mappings[0]?.rules;
    const setOf = ({ body }: Answered) => {
      const { set } = body as { set: unknown };
      return set && parseSavedMatches([set])[0];
    };
    async function opened(): Promise<SavedMatches> {
      await run([
        file("location", "ID,Name\nA,Hall\nB,Yard\nC,Dock", [null, "name"], {
          name: "parents.csv",
        }),
      ]);
      const name = unique("Rooms");
      await run([rooms("1", "Hall")], [{ sources: ["locations.csv"], name }]);
      return saved(name);
    }

    const state = async (id: string) => ({
      sets: await savedSets(),
      batches: await atSite("import_batch"),
      audit: (
        await h.pool.query(
          "SELECT count(*) FROM audit_entry WHERE table_name='import_matches' AND record_id=$1",
          [id],
        )
      ).rows,
    });

    const admin = async (name: string) =>
      h.bearer((await h.signIn(await h.person(name, "Admin"))).token);

    it("management serializes simultaneous Admin renames of one version", async () => {
      const { id, version } = await opened();
      const other = await admin("Fern Moss");
      const names = [unique("Blue"), unique("Gold")];
      const results = await Promise.all(
        names.map((name, i) =>
          call("POST", matches(), { id, version, name }, i ? other : ada),
        ),
      );
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
      const kept = (await savedSets()).find((s) => s.id === id);
      assert.ok(kept);
      assert.equal(
        kept.name,
        names[results.findIndex((r) => r.status === 200)],
      );
      assert.equal(kept.version, version + 1);
      const refused = results.find((r) => r.status === 409);
      assert.ok(refused);
      assert.deepEqual(setOf(refused), kept);
    });

    it("management keeps the first of two Admin renames and treats a repeated delete as gone", async () => {
      const { id, version } = await opened();
      const other = await admin("Sky Reed");
      const first = unique("First");
      assert.equal(
        (await call("POST", matches(), { id, version, name: first }, other))
          .status,
        200,
      );
      const current = await saved(first);
      const before = await state(id);
      const refused = await call("POST", matches(), {
        id,
        version,
        name: unique("Second"),
      });
      assert.equal(refused.status, 409);
      assert.deepEqual(refused.body, {
        error: "matches_changed",
        id,
        set: { split: null, ...current },
      });
      assert.deepEqual(await state(id), before);
      const remove = { id, version: current.version, name: null };
      assert.equal((await call("POST", matches(), remove)).status, 200);
      const gone = await state(id);
      assert.deepEqual((await call("POST", matches(), remove, other)).body, {
        error: "matches_changed",
        id,
        set: null,
      });
      assert.deepEqual(await state(id), gone);
    });

    for (const name of ["Later", null]) {
      it(`management refuses stale ${name ? "rename" : "delete"} after another Admin updates mappings`, async () => {
        const seen = await opened();
        const other = await admin(name ? "Reed Blue" : "Reed Gold");
        await run([rooms("2", "Yard")], update(seen));
        const current = await saved(seen.name);
        assert.notDeepEqual(targets(current), targets(seen));
        const before = await state(seen.id);
        const refused = await call(
          "POST",
          matches(),
          { id: seen.id, version: seen.version, name },
          other,
        );
        assert.equal(refused.status, 409);
        assert.deepEqual(refused.body, {
          error: "matches_changed",
          id: seen.id,
          set: { split: null, ...current },
        });
        assert.deepEqual(await state(seen.id), before);
      });
    }

    it("management requires a positive PostgreSQL integer version", async () => {
      const { id } = await opened();
      const before = await state(id);
      for (const name of ["New", null])
        for (const version of [
          undefined,
          null,
          "1",
          true,
          0,
          -1,
          1.5,
          2147483648,
          Number.MAX_SAFE_INTEGER + 1,
        ]) {
          const res = await call("POST", matches(), { id, version, name });
          assert.equal(res.status, 400);
          assert.deepEqual(res.body, { error: "bad_request" });
        }
      assert.deepEqual(await state(id), before);
    });

    it("refuses an older update, keeps the newer matches and imports nothing", async () => {
      const seen = await opened();
      await run([rooms("2", "Yard")], update(seen));
      const theirs = await saved(seen.name);
      const mine = [rooms("3", "Dock")];
      const digest = await preview(...mine);
      const before = (await atSite("import_batch")).length;
      const res = await confirm(mine, digest, update(seen));
      assert.equal(res.status, 409);
      assert.equal(errorOf(res), "matches_changed");
      assert.deepEqual(setOf(res), theirs);
      assert.deepEqual(targets(await saved(seen.name)), targets(theirs));
      assert.equal((await atSite("import_batch")).length, before);
      assert.equal((await atSite("location")).length, 5);
      const own = unique("Mine");
      const kept = await confirm(mine, digest, [
        { sources: ["locations.csv"], name: own },
      ]);
      assert.equal(kept.status, 201, JSON.stringify(kept.body));
      assert.deepEqual(targets(await saved(seen.name)), targets(theirs));
      await run([rooms("4", "Dock")], update(theirs));
      assert.deepEqual(
        targets(await saved(seen.name)),
        targets(await saved(own)),
      );
    });

    it("keeps a newer name, and says when the set is gone", async () => {
      const seen = await opened();
      const renamed = unique("Renamed");
      const mine = [rooms("2", "Yard")];
      const digest = await preview(...mine);
      let version = seen.version;
      for (const name of [renamed, null]) {
        await call("POST", matches(), { id: seen.id, name, version });
        const res = await confirm(mine, digest, update(seen));
        assert.equal(errorOf(res), "matches_changed");
        const current = (await savedSets()).find(({ id }) => id === seen.id);
        if (current) version = current.version;
        assert.equal(current?.name ?? null, name);
        assert.deepEqual(setOf(res), current ?? null);
      }
      assert.equal((await atSite("location")).length, 4);
    });

    it("lets one of two updates from the same version through", async () => {
      const seen = await opened();
      const here = site;
      const there = (await h.createSite(unique("Plant"), [])).id;
      const asks = [];
      for (const [at, id, to] of [
        [here, "2", "Yard"],
        [there, "3", "Dock"],
      ] as const) {
        site = at;
        if (at === there)
          await run([
            file("location", "ID,Name\nC,Dock", [null, "name"], {
              name: "parents.csv",
            }),
          ]);
        const files = [rooms(id, to)];
        asks.push({ at, files, digest: (await preview(...files)).digest, to });
      }
      const results = await Promise.all(
        asks.map(({ at, files, digest }) =>
          call("POST", `/api/sites/${at}/imports`, {
            ...answers.sent({ files }),
            digest,
            id: randomUUID(),
            save: update(seen),
          }),
        ),
      );
      assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409]);
      const won = results.findIndex(({ status }) => status === 201);
      assert.equal(errorOf(results[1 - won] as Answered), "matches_changed");
      assert.deepEqual(targets(await saved(seen.name)), [
        { column: 2, matches: [{ from: "Old", to: asks[won]?.to }] },
      ]);
    });
  });

  it("refuses a set for a file that isn't in the import, twice for one file, or of files that disagree", async () => {
    const at = (name: string, to: string) =>
      file(
        "location",
        "ID,Name,In\n1,Hall,\n2,Bay,H",
        [null, "name", "parent"],
        {
          name,
          rules: [{ column: 2, matches: [{ from: "H", to }] }],
        },
      );
    const files = [at("a.csv", "Hall"), at("b.csv", "Bay")];
    const seen = await preview(...files);
    const name = unique("Set");
    for (const save of [
      [{ sources: ["c.csv"], name }],
      [{ sources: [], name }],
      [
        { sources: ["a.csv"], name },
        { sources: ["a.csv"], name: `${name} 2` },
      ],
      [{ sources: ["a.csv", "b.csv"], name }],
      [{ sources: ["a.csv"], name: " " }],
      [{ sources: ["a.csv"], name, extra: 1 }],
    ])
      assert.equal(
        (await confirm(files, seen, save)).status,
        400,
        JSON.stringify(save),
      );
    assert.deepEqual(await atSite("location"), []);
  });

  it("saves the kind column with both kinds, and an update keeps what a later file lacks", async () => {
    const mapping = (kind: Kind): ImportMapping => ({
      kind,
      identify: 1,
      columns: [null, null, "name", kind === "asset" ? "location" : null],
    });
    const mixed = (rows: string, choices: [string, Kind | "left_out"][]) => {
      const kinds = new Set(choices.map(([, kind]) => kind));
      return {
        file_name: "mixed.csv",
        file: Buffer.from(`What,ID,Name,In\n${rows}`).toString("base64"),
        sources: [
          {
            sheet: null,
            header_row: 1,
            split: {
              column: 0,
              choices: choices.map(([value, kind]) => ({ value, kind })),
            },
            mappings: (["location", "asset"] as const)
              .filter((k) => kinds.has(k))
              .map(mapping),
          },
        ],
      };
    };
    const name = unique("Mixed");
    const save = [{ sources: ["mixed.csv"], name }];
    const first = await run(
      [
        mixed("Room,L1,Hall,\nMachine,A1,Press,Hall\nDial,M1,Gauge,", [
          ["Room", "location"],
          ["Machine", "asset"],
          ["Dial", "left_out"],
        ]),
      ],
      save,
    );
    assert.deepEqual([first.counts.new, first.counts.left_out], [2, 1]);
    const { id, version, split } = await saved(name);
    assert.equal(split?.choices.length, 3);
    await run(
      [mixed("Area,L2,Bay,", [["Area", "location"]])],
      [{ sources: ["mixed.csv"], name, update: { id, version } }],
    );
    const updated = await saved(name);
    assert.deepEqual(updated.split?.choices.map(({ value }) => value).sort(), [
      "Area",
      "Dial",
      "Machine",
      "Room",
    ]);
    assert.deepEqual(
      updated.mappings.map(({ kind }) => kind),
      ["location", "asset"],
    );
  });

  it("keeps each company's matches private, including rename, delete and update on import", async () => {
    const id = randomUUID();
    const foreign = await withActor(h.pool, h.admin, async (tx) => {
      await createRecord(tx, "organisation", { id, name: "Copper Orchard" });
      return createRecord(tx, "import_matches", {
        organisation_id: id,
        headers: '["ID","Name"]',
        name: "Foreign",
        mappings: JSON.stringify([
          { kind: "location", columns: [null, "name"], identify: 0 },
        ]),
      });
    });
    assert.ok(!(await savedSets()).some((s) => s.id === foreign.id));
    // Another company's set reads the same as one that was deleted.
    for (const name of ["Other", null]) {
      const refused = await call("POST", matches(), {
        id: foreign.id,
        name,
        version: 1,
      });
      assert.equal(refused.status, 409);
      assert.deepEqual(refused.body, {
        error: "matches_changed",
        id: foreign.id,
        set: null,
      });
    }
    const send = file("location", "ID,Name\n1,Stone", [null, "name"]);
    const result = await confirm([send], await preview(send), [
      {
        sources: ["locations.csv"],
        name: "Other",
        update: { id: foreign.id, version: 1 },
      },
    ]);
    assert.equal(result.status, 409);
    assert.deepEqual(await atSite("location"), []);
  });

  it("mixed Undo keeps the retired asset, its location and the reused value matches in either file order", async () => {
    const rooms = file("location", "ID,Name\nL1,Dock\nL2,Hall", [null, "name"]);
    const machines = file(
      "asset",
      "ID,Name,Area\nA1,Press,D\nA2,Pump,H\nA3,Fan,Offsite",
      [null, "name", "location"],
      {
        rules: [
          {
            column: 2,
            matches: [
              { from: "D", to: "Dock" },
              { from: "H", to: "Hall" },
              { from: "Offsite", to: null },
            ],
          },
        ],
      },
    );
    const name = unique("Equipment");
    await run([rooms, machines], [{ sources: ["assets.csv"], name }]);
    const set = await saved(name);
    const assets = {
      ...machines,
      sources: [{ sheet: null, header_row: 1, mappings: set.mappings }],
    };

    for (const files of [
      [rooms, assets],
      [assets, rooms],
    ]) {
      site = (await h.createSite(unique("Plant"), [])).id;
      const batch = await run(files);
      assert.equal(batch.counts.new, 4);
      assert.equal(batch.counts.left_out, 1);
      const press = batch.outcomes.find((o) => o.source_id === "A1")?.record_id;
      assert.ok(press);
      const retired = await call("POST", `/api/assets/${press}/retire`, {
        reason: "Scrapped",
        children: "move_up",
        child_ids: [],
      });
      assert.equal(retired.status, 200);
      const path = `${imports()}/${batch.id}/undo`;
      const undo = parseImportUndo((await call("GET", path)).body);
      assert.ok(undo.state === "ready");
      assert.equal(
        (await call("POST", path, { digest: undo.digest })).status,
        200,
      );
      assert.deepEqual(await saved(name), set);

      const again = await preview(...files);
      assert.equal(again.counts.new, 2);
      assert.equal(again.counts.left_out, 1);
      assert.equal(again.counts.refreshed, 2);
      for (const kind of ["asset", "location"] as const) {
        const rows = await atSite(kind);
        assert.equal(rows.length, 1);
        const kept = rows[0];
        assert.equal(kept.name, kind === "asset" ? "Press" : "Dock");
        assert.ok(kept.undone_at);
        const outcome = again.outcomes.find((o) => o.name === kept.name);
        assert.equal(outcome?.result, "refreshed");
        assert.deepEqual(outcome.reason, {
          code: "refreshed",
          revived: true,
          differences: [],
        });
      }
    }
  });

  it("a saved set never brings a kept, undone asset in twice, and never proves an unknown layout is the same source", async () => {
    await run([file("location", "ID,Name\nL1,Dock", [null, "name"])]);
    const heads = "No,Name,Area,Serial\n";
    const columns: Field[] = [null, "name", "location", "serial_number"];
    const rules = [{ column: 2, matches: [{ from: "D", to: "Dock" }] }];
    const send = (identify: number | null = 0, csv = heads) =>
      file("asset", `${csv}P1,Press,D,S1`, columns, { identify, rules });
    const name = unique("Presses");
    const batch = await run([send()], [{ sources: ["assets.csv"], name }]);
    const press = batch.outcomes[0]?.record_id;
    assert.ok(press);
    const retired = await call("POST", `/api/assets/${press}/retire`, {
      reason: "Scrapped",
      children: "move_up",
      child_ids: [],
    });
    assert.equal(retired.status, 200, JSON.stringify(retired.body));
    const undoPath = `${imports()}/${batch.id}/undo`;
    const undo = parseImportUndo((await call("GET", undoPath)).body);
    assert.ok(undo.state === "ready");
    assert.equal(
      (await call("POST", undoPath, { digest: undo.digest })).status,
      200,
    );

    // The undo leaves the saved set, and the kept asset keeps its old number.
    const [mapping] = (await saved(name)).mappings;
    assert.deepEqual(mapping, { kind: "asset", columns, identify: 0, rules });
    const kept = await preview(send());
    assert.deepEqual(kept.counts, {
      new: 0,
      refreshed: 1,
      no_change: 0,
      skipped: 0,
      left_out: 0,
      error: 0,
    });
    assert.deepEqual(kept.outcomes[0]?.reason, {
      code: "refreshed",
      revived: true,
      differences: [],
    });

    // The same layout with no identifying column, or another one, is refused.
    assert.equal(errorOf(await ask([send(null)])), "needs_identifying_column");
    assert.equal(
      errorOf(await ask([answer(send(3), batch.id)])),
      "identified_by_other_column",
    );

    // Under renamed columns nothing says it is the same source, so the file
    // comes in only once the Admin says, by its old number or another one.
    const renamed = "Tag,Title,Place,Serial no\n";
    for (const identify of [0, 3])
      assert.deepEqual(await ask([send(identify, renamed)]), {
        status: 409,
        body: needed(
          asked(
            "assets.csv",
            ["asset"],
            [
              from(
                batch,
                "assets.csv",
                ["locations.csv", "assets.csv"],
                ["location", "asset"],
                false,
              ),
            ],
          ),
        ),
      });
    const said = (identify: number, continues: string | null) =>
      answer(send(identify, renamed), continues);
    const back = await preview(said(0, batch.id));
    assert.deepEqual(
      back.outcomes.map((o) => o.reason),
      [{ code: "refreshed", revived: true, differences: [] }],
    );
    assert.equal(errorOf(await ask([said(3, batch.id)])), "no_shared_ids");
    // A new system's file names the dock by its code in Hum: "Dock" is another's.
    const [dock] = await atSite("location");
    const own = file("asset", `${renamed}P1,Press,${dock.code},S1`, columns, {
      identify: 3,
      rules: [{ column: 2, matches: [{ from: dock.code, to: dock.code }] }],
    });
    assert.equal((await preview(answer(own, null))).counts.new, 1);
  });

  it("knows a record by its old number in another file order, under new headings and with other matches", async () => {
    const yard: Field[] = [null, "name"];
    const columns: Field[] = [null, "name", "location"];
    const area = (from: string) => [
      { column: 2, matches: [{ from, to: "Dock" }] },
    ];
    const places = file("location", "ID,Name\nL1,Dock", yard);
    const west = file("asset", "ID,Name,Area\nP1,Press,D\nP2,Ram,D", columns, {
      rules: area("D"),
      name: "west.csv",
    });
    const east = file("asset", "ID,Name,Area\nP2,Ram,D\nP3,Saw,D", columns, {
      rules: area("D"),
      name: "east.csv",
    });
    const byNumber = ({ outcomes }: ImportPreview) =>
      outcomes
        .map((o) => [o.kind, o.source_id, o.result, o.reason?.code ?? null])
        .sort();
    const first = await preview(west, east, places);
    assert.deepEqual(
      byNumber(first),
      byNumber(await preview(places, east, west)),
    );
    assert.equal(first.counts.new, 4);
    const { id } = await run([west, east, places]);

    const later = file(
      "asset",
      "Place,Tag,Title\nBay D,P3,Saw\nBay D,P1,Press",
      ["location", null, "name"],
      {
        identify: 1,
        rules: [{ column: 0, matches: [{ from: "Bay D", to: "Dock" }] }],
        name: "later.csv",
      },
    );
    const again = await preview(answer(later, id), east, places);
    assert.deepEqual([again.counts.new, again.counts.no_change], [0, 4]);

    // A match can change a value, never the number a record is known by.
    const swapped = await preview(
      file("asset", "ID,Name,Area\nP1,Ram,D", columns, { rules: area("D") }),
    );
    assert.deepEqual(byNumber(swapped), [
      ["asset", "P1", "refreshed", "refreshed"],
    ]);
  });

  it("counts a record left out on purpose apart from an error, even when its row also has a fault", async () => {
    await run([file("location", "ID,Name\nL1,Dock", [null, "name"])]);
    const seen = await preview(
      file(
        "asset",
        "ID,Name,Area,Make,Date\nP1,Press,Dock,Sold,31/02/2026\nP2,Ram,Dock,Kept,31/02/2026\nP3,Saw,Dock,Kept,17/04/2026",
        [null, "name", "location", "make", "installed_on"],
        {
          rules: [
            {
              column: 3,
              matches: [
                { from: "Sold", to: null },
                { from: "Kept", to: "Kept" },
              ],
            },
          ],
        },
      ),
    );
    assert.deepEqual(
      seen.outcomes.map((o) => [o.source_id, o.result, o.reason?.code ?? null]),
      [
        ["P1", "left_out", "left_out"],
        ["P2", "error", "bad_date"],
        ["P3", "new", null],
      ],
    );
    assert.deepEqual(
      [seen.counts.left_out, seen.counts.error, seen.counts.new],
      [1, 1, 1],
    );
  });
});
