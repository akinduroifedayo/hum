import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import {
  createRecord,
  setAuditContext,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type ImportField,
  type ImportOutcome,
  type ImportPreview,
  type ImportReport,
  type ImportSelection,
  parseAgentProposalDetail,
  parseAgentWithKey,
  parseImportPreview,
  parseImportReport,
  parseImportUndo,
} from "@hum/session";
import { parseAuditPage } from "../../mobile/src/audit/types.ts";
import { editsSince } from "../src/import-history.ts";
import { REVIEW_UNDO_GRACE_MS } from "../src/undo-time.ts";
import {
  asked,
  needed,
  from as option,
  takingSuggestions,
} from "./import-answers.ts";
import { crossFileKeys, fixtures } from "./import-fixtures/cases.ts";
import { type Editor, ImportModel, type MappedRow } from "./import-model.ts";
import {
  callHeaders,
  conflictsBy,
  count,
  type SyncHarness,
  services,
  startSyncHarness,
} from "./sync-harness.ts";

type Kind = "asset" | "location";
type Headers = Record<string, string>;
type Values = Record<string, unknown>;
type Choice = Partial<
  Pick<ImportSelection, "continues" | "continues_file" | "system" | "split">
>;
type Sent = { file_name: string; file: string; sources: ImportSelection[] };

const fixture = (name: string) =>
  readFileSync(new URL(`./import-fixtures/${name}`, import.meta.url), "utf8");

const HEADS: Readonly<Record<string, ImportField>> = {
  Name: "name",
  Title: "name",
  Parent: "parent",
  "Parent Location": "parent",
  "Parent Asset": "parent",
  Location: "location",
  "Location Name": "location",
  "Stands at": "location",
  "Serial Number": "serial_number",
  Serial: "serial_number",
  "Serial no": "serial_number",
  Make: "make",
  Model: "model",
  Installed: "installed_on",
};

const HALLS = "ID,Name,Parent\nL1,Kiln Hall,\nL2,Coil Bay,L1\nL3,Dock,\n";
const PUMPS =
  "ID,Name,Location,Parent,Serial\nA1,Coil press,L2,,S1\nA2,Coil pump,L2,A1,S2\nA3,Quench fan,L1,,S3\n";

function sheet(
  kind: Kind,
  csv: string,
  {
    identify = 0,
    order,
    file_name = `${kind}s.csv`,
    leaveOut,
    ...choice
  }: Choice & {
    identify?: number | null;
    order?: "day" | "month";
    file_name?: string;
    /** Leaves out each record whose make is `out`. */
    leaveOut?: boolean;
  } = {},
): Sent {
  const heads = csv.split(/\r?\n/)[0]?.split(",") ?? [];
  const columns = heads.map((head) => HEADS[head] ?? null);
  const dates = columns.indexOf("installed_on");
  const rules = [
    ...(order ? [{ column: dates, order }] : []),
    ...(leaveOut
      ? [
          {
            column: columns.indexOf("make"),
            matches: [
              { from: "in", to: "in" },
              { from: "out", to: null },
            ],
          },
        ]
      : []),
  ];
  return {
    file_name,
    file: Buffer.from(csv).toString("base64"),
    sources: [
      {
        sheet: null,
        header_row: 1,
        mappings: [
          { kind, columns, identify, ...(rules.length > 0 ? { rules } : {}) },
        ],
        ...choice,
      },
    ],
  };
}

const results = (
  outcomes: readonly Pick<ImportOutcome, "source_id" | "result" | "reason">[],
) => outcomes.map((o) => [o.source_id, o.result, o.reason?.code ?? null]);

/** Mulberry32: the same seed gives the same sequence everywhere. */
function randomFrom(seed: number): () => number {
  let state = seed * 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("importing again (#1497)", () => {
  let h: SyncHarness;
  let ada: Headers;
  let site: string;
  let skew = 0;
  const now = () => Date.now() + skew;

  before(async () => {
    h = await startSyncHarness({ now });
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
  async function ok(who: Headers, method: string, path: string, body?: Values) {
    const res = await call(who, method, path, body);
    assert.ok(res.status < 300, `${path}: ${JSON.stringify(res)}`);
    return res.body;
  }
  const imports = () => `/api/sites/${site}/imports`;
  const see = (...files: Sent[]) =>
    call(ada, "POST", `${imports()}/preview`, { files });
  const answers = takingSuggestions(({ files }) => see(...(files as Sent[])));
  async function preview(...files: Sent[]): Promise<ImportPreview> {
    const { status, body } = await answers.preview({ files });
    assert.equal(status, 200, JSON.stringify(body));
    return parseImportPreview(body);
  }
  const confirm = (files: Sent[], digest: string, id: string = randomUUID()) =>
    call(ada, "POST", imports(), { ...answers.sent({ files }), id, digest });
  async function run(...files: Sent[]): Promise<ImportReport> {
    const seen = await preview(...files);
    const { status, body } = await confirm(files, seen.digest);
    assert.equal(status, 201, JSON.stringify(body));
    const report = parseImportReport(body);
    // What was promised is what was done.
    assert.deepEqual(report.counts, seen.counts);
    assert.deepEqual(report.missing, seen.missing);
    return report;
  }
  const refusal = async (...files: Sent[]) => {
    const { status, body } = await see(...files);
    return { status, ...body };
  };

  const idOf = (report: ImportReport, source: string): string => {
    const id = report.outcomes.find((o) => o.source_id === source)?.record_id;
    assert.ok(id, `${source} came in`);
    return id;
  };
  const rowOf = async (kind: Kind, id: string) =>
    (await h.pool.query(`SELECT * FROM ${kind} WHERE id = $1`, [id])).rows[0];
  const make = async (table: string, values: Values, on = site) =>
    (
      await withActor(h.pool, h.admin, (tx) =>
        createRecord(tx, table, { site_id: on, ...values }),
      )
    ).id;
  const rename = (id: string, name: string, kind: Kind = "asset") =>
    ok(ada, "PATCH", `/api/${kind}s/${id}`, { name });
  const retire = (id: string) =>
    ok(ada, "POST", `/api/assets/${id}/retire`, {
      reason: "Scrapped",
      children: "move_up",
      child_ids: [],
    });
  async function undo(batch: { id: string }) {
    const path = `${imports()}/${batch.id}/undo`;
    const plan = parseImportUndo(await ok(ada, "GET", path));
    assert.ok(plan.state === "ready", JSON.stringify(plan));
    return parseImportReport(
      await ok(ada, "POST", path, { digest: plan.digest }),
    );
  }
  const wasBefore = async (batch: { id: string }) =>
    (
      await h.pool.query(
        `SELECT f.record_id, f.kind, f.before, f.undone_at IS NOT NULL AS hidden, f.edited_by
         FROM import_batch_refresh f JOIN import_batch_row r USING (batch_id, record_id)
         WHERE f.batch_id = $1 ORDER BY r.position`,
        [batch.id],
      )
    ).rows;
  /** Every row the site has, for proving that nothing was written. */
  const everything = async () =>
    (
      await h.pool.query(
        `SELECT to_jsonb(x) AS row FROM asset x WHERE site_id = $1
         UNION ALL SELECT to_jsonb(x) FROM location x WHERE site_id = $1
         UNION ALL SELECT to_jsonb(x) FROM import_batch x WHERE site_id = $1
         UNION ALL SELECT to_jsonb(x) FROM import_batch_refresh x WHERE site_id = $1
         UNION ALL SELECT to_jsonb(x) FROM import_batch_missing x WHERE site_id = $1
         UNION ALL SELECT to_jsonb(x) FROM asset_event x WHERE site_id = $1
         UNION ALL SELECT jsonb_build_object('audit', count(*)) FROM audit_entry WHERE site_id = $1
         ORDER BY 1`,
        [site],
      )
    ).rows;
  /** A checksum of every table. Only the session reading it may move. */
  const database = async () => {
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
  };
  /** Both routes refuse the files the same way, and nothing anywhere is written. */
  async function refused(files: Sent[], error: Values) {
    const before = await database();
    const seen = await see(...files);
    assert.deepEqual([seen.status, seen.body], [409, error]);
    const sent = await confirm(files, "0".repeat(64));
    assert.deepEqual([sent.status, sent.body], [409, error]);
    assert.deepEqual(await database(), before);
  }
  const noise = () =>
    Promise.all(
      ["hum_event", "notification", "notification_item", "mail_queue"].map(
        (table) => count(h.pool, `SELECT count(*) AS n FROM ${table}`),
      ),
    );
  /** Waits until some backend of this database is held up by another. */
  async function waiting() {
    for (let i = 0; i < 400; i++) {
      const held = await count(
        h.pool,
        `SELECT count(*) AS n FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      if (held > 0) return;
      await new Promise((done) => setTimeout(done, 10));
    }
    assert.fail("nothing waited for a lock");
  }

  describe("the newer export of the test set", () => {
    it("gives every outcome its answer key names, and keeps what each one was", async () => {
      await run(sheet("location", fixture("atlas-location.csv")));
      const first = await run(sheet("asset", fixture("atlas-asset.csv")));
      await rename(idOf(first, "A2"), "Coil pump with spare motor");
      const quiet = await noise();
      const again = await run(
        sheet("asset", fixture("refresh-assets.csv"), {
          file_name: "refresh-assets.csv",
        }),
      );
      assert.deepEqual(await noise(), quiet);

      const key = fixtures["refresh-assets.csv"].rows;
      assert.deepEqual(
        again.outcomes.map((o) => [o.source_id, o.result]),
        key.map((o) => [o.id, o.result]),
      );
      for (const { id, fields } of key) {
        const row = await rowOf("asset", idOf(again, id));
        assert.deepEqual(
          [row.name, row.serial_number],
          [fields.name, fields.serial],
        );
      }
      assert.deepEqual(
        again.missing.map((m) => [m.kind, m.source_id, m.name, m.hidden]),
        [["asset", crossFileKeys.refreshMissing.id, "Quench fan", false]],
      );
      assert.deepEqual(again.counts, {
        new: 1,
        refreshed: 1,
        no_change: 0,
        skipped: 1,
        left_out: 0,
        error: 0,
      });
      const edited = again.outcomes[1]?.reason;
      assert.ok(edited?.code === "edited");
      assert.deepEqual([edited.by, edited.name], ["person", "Ada Admin"]);
      assert.ok(edited.differences.some((d) => d.field === "name"));

      const a1 = idOf(first, "A1");
      assert.deepEqual(await wasBefore(again), [
        {
          record_id: a1,
          kind: "asset",
          before: { name: "Coil pump" },
          hidden: false,
          edited_by: null,
        },
      ]);
      const { rows } = await h.pool.query(
        `SELECT source, source_id, source_name, created_by, before_value ->> 'name' AS was
         FROM audit_entry WHERE record_id = $1 AND action = 'update'`,
        [a1],
      );
      assert.deepEqual(rows, [
        {
          source: "import",
          source_id: again.id,
          source_name: "refresh-assets.csv",
          created_by: h.admin,
          was: "Coil pump",
        },
      ]);
      const [listed] = (
        (await ok(ada, "GET", imports())) as { imports: ImportReport[] }
      ).imports;
      assert.deepEqual(listed?.counts, again.counts);
    });

    it("the same file sent again finds every record, and changes nothing", async () => {
      const files = [sheet("location", HALLS), sheet("asset", PUMPS)];
      await run(...files);
      const before = await everything();
      const seen = await preview(...files);
      assert.equal(seen.counts.no_change, 6);
      assert.deepEqual(seen.missing, []);
      const sent = await confirm(files, seen.digest);
      assert.deepEqual(
        [sent.status, sent.body],
        [409, { error: "nothing_new" }],
      );
      assert.deepEqual(await everything(), before);
    });
  });

  describe("which source a file is from", () => {
    const own = "Tag,Title,Place\n";

    it("goes by the identifying column's heading, so fewer or more columns are still that source", async () => {
      await run(sheet("location", HALLS), sheet("asset", PUMPS));
      const fewer = await preview(
        sheet("asset", "Name,ID\nCoil press II,A1\n", { identify: 1 }),
      );
      assert.deepEqual(results(fewer.outcomes), [
        ["A1", "refreshed", "refreshed"],
      ]);
      assert.deepEqual(
        fewer.missing.map((m) => m.source_id),
        ["A2", "A3"],
      );
      const more = await preview(
        sheet(
          "asset",
          "ID,Name,Location,Parent,Serial,Make\nA1,Coil press,L2,,S1,Müller\n",
        ),
      );
      assert.deepEqual(more.outcomes[0]?.reason, {
        code: "refreshed",
        revived: false,
        differences: [{ field: "make", hum: null, file: "Müller" }],
      });
    });

    /** The locations' own import, as something a file could be from. */
    const halls = (batch: ImportReport, fits: boolean) =>
      option(batch, "locations.csv", ["locations.csv"], ["location"], fits);

    it("a file nothing ties to it comes in only once the Admin says where it is from", async () => {
      const first = await run(sheet("location", HALLS));
      const file = "Tag,Title\nL1,Kiln Hall\nL2,Welding shop\n";
      const more = `${file}L9,Annex\n`;
      for (const csv of [file, more])
        await refused(
          [sheet("location", csv)],
          needed(asked("locations.csv", ["location"], [halls(first, false)])),
        );

      const continues = first.id;
      const said = await preview(sheet("location", file, { continues }));
      assert.deepEqual(results(said.outcomes), [
        ["L1", "no_change", null],
        ["L2", "refreshed", "refreshed"],
      ]);
      // L9 is a new record only if Tag holds what ID did. Its old heading says so.
      await refused([sheet("location", more, { continues })], {
        error: "identifier_unconfirmed",
        batch: 1,
        heading: "ID",
        value: "L9",
        source: "locations.csv",
        kind: "location",
      });
      const under = await preview(
        sheet("location", more.replace("Tag", "ID"), { continues }),
      );
      assert.deepEqual(results(under.outcomes), [
        ["L1", "no_change", null],
        ["L2", "refreshed", "refreshed"],
        ["L9", "new", null],
      ]);
      const other = await preview(sheet("location", more, { continues: null }));
      assert.deepEqual(other.counts.new, 3);
      assert.deepEqual(other.missing, []);
    });

    it("a number only another source gave changes no record in a file that fits its own source", async () => {
      await run(sheet("location", HALLS));
      await run(
        sheet("location", "Tag,Title\nT1,Annex\nT2,Yard\n", {
          continues: null,
        }),
      );
      const before = await everything();
      const seen = await preview(
        sheet("location", "ID,Name\nL1,Kiln Hall\nT1,Shed\nT2,Yard\n"),
      );
      assert.deepEqual(results(seen.outcomes), [
        ["L1", "no_change", null],
        ["T1", "new", null],
        ["T2", "new", null],
      ]);
      assert.deepEqual(await everything(), before);
    });

    it("two sources with the same numbers and names never touch each other's records", async () => {
      const west = await run(sheet("location", HALLS));
      const east = await run(sheet("location", HALLS, { continues: null }));
      assert.equal(east.counts.new, 3);
      const newer = HALLS.replace("Dock", "East dock");
      const unclear = await refusal(sheet("location", newer));
      assert.deepEqual(unclear, {
        status: 409,
        ...needed(
          asked(
            "locations.csv",
            ["location"],
            [halls(east, true), halls(west, true)],
          ),
        ),
      });
      const again = await run(sheet("location", newer, { continues: east.id }));
      assert.deepEqual(again.counts, {
        ...again.counts,
        refreshed: 1,
        no_change: 2,
        new: 0,
      });
      assert.equal((await rowOf("location", idOf(west, "L3"))).name, "Dock");
      assert.equal(
        (await rowOf("location", idOf(east, "L3"))).name,
        "East dock",
      );
      // Naming any import of the source names the source.
      const later = await preview(
        sheet("location", "ID,Name,Parent\nL1,East hall,\n", {
          continues: again.id,
        }),
      );
      assert.deepEqual(
        later.missing.map((m) => m.id),
        [idOf(east, "L2"), idOf(east, "L3")],
      );
    });

    it("an import whose records of the kind all matched still names its source", async () => {
      await run(sheet("location", HALLS));
      const assets = await run(sheet("asset", "ID,Name,Location\nA1,Fan,L1\n"));
      // An import that never held the kind still names the system.
      const named = await preview(
        sheet("location", "Tag,Title\nL1,Kiln Hall\n", {
          continues: assets.id,
        }),
      );
      assert.deepEqual(results(named.outcomes), [["L1", "no_change", null]]);
      const [batch] = (
        (await ok(ada, "GET", imports())) as { imports: ImportReport[] }
      ).imports.slice(-1);
      const matched = await run(
        sheet("location", "Tag,Title\nL1,Kiln Hall\n", {
          continues: batch?.id,
        }),
        sheet("asset", "ID,Name,Location\nA2,Saw,L1\n"),
      );
      const next = await preview(
        sheet("location", "Nr,Title\nL1,Kiln Hall II\n", {
          continues: matched.id,
        }),
      );
      assert.deepEqual(results(next.outcomes), [
        ["L1", "refreshed", "refreshed"],
      ]);
    });

    it("refuses a source that shares no number, two answers for one kind, and an import that isn't here", async () => {
      const first = await run(sheet("location", HALLS));
      const none = await refusal(
        sheet("location", "Tag,Title\nX1,Kiln Hall\n", { continues: first.id }),
      );
      assert.deepEqual(none, {
        status: 409,
        error: "no_shared_ids",
        batch: 1,
        source: "locations.csv",
        kind: "location",
      });
      assert.deepEqual(
        await refusal(sheet("location", HALLS, { continues: randomUUID() })),
        { status: 400, error: "bad_request" },
      );
      const beside = (choice: Choice) => [
        sheet("location", HALLS, { continues: first.id }),
        sheet("location", `${own}X1,Shed,\n`, {
          continues: null,
          file_name: "own.csv",
          ...choice,
        }),
      ];
      await refused(
        beside({}),
        needed(
          asked("own.csv", ["location"], [halls(first, false)], {
            group: true,
          }),
        ),
      );
      assert.equal((await preview(...beside({ system: "own" }))).counts.new, 1);
      const here = site;
      site = await newSite();
      assert.equal(
        (await refusal(sheet("location", HALLS, { continues: first.id })))
          .status,
        400,
      );
      assert.equal((await preview(sheet("location", HALLS))).counts.new, 3);
      site = here;
    });

    it("an import from before sources were kept is known by its columns", async () => {
      const first = await run(sheet("location", HALLS));
      await h.pool.query("ALTER TABLE import_batch DISABLE TRIGGER USER");
      await h.pool.query(
        "UPDATE import_batch SET continues = NULL WHERE id = $1",
        [first.id],
      );
      await h.pool.query("ALTER TABLE import_batch ENABLE TRIGGER USER");
      const again = await run(
        sheet("location", HALLS.replace("Dock", "Wet dock")),
      );
      assert.equal(again.counts.refreshed, 1);
      const { rows } = await h.pool.query(
        "SELECT continues FROM import_batch WHERE id = $1",
        [again.id],
      );
      assert.deepEqual(rows, [{ continues: { location: [first.id] } }]);
    });

    it("a file with no identifying column is refused the second time, whatever source it says", async () => {
      await run(sheet("location", HALLS));
      const [file] = [sheet("location", HALLS)];
      const mapping = file?.sources[0]?.mappings[0];
      assert.ok(file && mapping);
      mapping.identify = null;
      for (const continues of [undefined, null]) {
        const [source] = file.sources;
        assert.ok(source);
        if (continues === null) source.continues = null;
        const { status, error } = (await refusal(file)) as Values;
        assert.deepEqual([status, error], [409, "needs_identifying_column"]);
      }
    });

    it("a record made by hand under the same name is never matched", async () => {
      const files = [
        sheet("location", HALLS),
        sheet("asset", "ID,Name,Location\nA1,Coil press,L2\n"),
      ];
      const first = await run(...files);
      const byHand = await make("asset", {
        name: "Coil press",
        location_id: idOf(first, "L2"),
      });
      const before = await rowOf("asset", byHand);
      const again = await run(
        sheet(
          "asset",
          "ID,Name,Location\nA1,Coil press mk 2,L2\nA7,Coil press,L2\n",
        ),
      );
      assert.deepEqual(results(again.outcomes), [
        ["A1", "refreshed", "refreshed"],
        ["A7", "new", null],
      ]);
      assert.notEqual(idOf(again, "A7"), byHand);
      assert.deepEqual(await rowOf("asset", byHand), before);
    });

    it("another site's records never match", async () => {
      const here = site;
      const first = await run(sheet("location", HALLS));
      site = await newSite();
      const there = await run(
        sheet("location", HALLS.replace("Dock", "Other dock")),
      );
      assert.equal(there.counts.new, 3);
      site = here;
      assert.equal((await rowOf("location", idOf(first, "L3"))).name, "Dock");
    });
  });

  describe("a second file under other columns", () => {
    it("never brings back a record that another source gave and an undo hid", async () => {
      const first = await run(sheet("location", HALLS), sheet("asset", PUMPS));
      const { code } = await rowOf("location", idOf(first, "L2"));
      const other = await run(
        sheet("asset", `Tag,Title,Stands at\nT1,Hoist,${code}\n`, {
          continues: null,
        }),
      );
      await retire(idOf(other, "T1"));
      await undo(other);
      const hidden = await rowOf("asset", idOf(other, "T1"));
      assert.ok(hidden.undone_at);
      const next = await run(
        sheet("asset", "ID,Name,Location\nT1,Hoist,L2\n", {
          continues: first.id,
        }),
      );
      assert.deepEqual(results(next.outcomes), [["T1", "new", null]]);
      assert.notEqual(idOf(next, "T1"), hidden.id);
      assert.deepEqual(await rowOf("asset", hidden.id), hidden);
    });

    const from = (kind: Kind) => ({ source: `${kind}s.csv`, kind });
    const unknown = (
      kind: Kind,
      batch: ImportReport,
      files: string[],
      kinds: Kind[],
    ) =>
      needed(
        asked(
          `${kind}s.csv`,
          [kind],
          [option(batch, `${kind}s.csv`, files, kinds, false)],
        ),
      );
    const total = async (kind: Kind) =>
      count(h.pool, `SELECT count(*) AS n FROM ${kind} WHERE site_id = $1`, [
        site,
      ]);

    it("with another identifying column, is never taken for new records or matched by name", async () => {
      // No number of the old system's: the Admin picks the serial number.
      const [, first] = [
        await run(sheet("location", HALLS)),
        await run(
          sheet(
            "asset",
            "Name,Location,Serial\nCoil press,L2,S1\nCoil pump,L2,S2\n",
            { identify: 2 },
          ),
        ),
      ];
      const continues = first.id;
      const other = (numbers: [string, string], choice: Choice = {}) =>
        sheet(
          "asset",
          `Title,Stands at,Nr\nCoil press,L2,${numbers[0]}\nCoil pump II,L2,${numbers[1]}\n`,
          { identify: 2, ...choice },
        );
      await refused(
        [other(["N1", "N2"])],
        unknown(
          "asset",
          first,
          ["locations.csv", "assets.csv"],
          ["location", "asset"],
        ),
      );
      // Not even when a number happens to be one Hum has.
      await refused(
        [other(["S1", "N2"])],
        unknown(
          "asset",
          first,
          ["locations.csv", "assets.csv"],
          ["location", "asset"],
        ),
      );
      await refused([other(["N1", "N2"], { continues })], {
        error: "no_shared_ids",
        batch: 2,
        ...from("asset"),
      });
      // The same numbers and a new record, or other numbers and a chance match?
      await refused([other(["S1", "N2"], { continues })], {
        error: "identifier_unconfirmed",
        batch: 2,
        heading: "Serial",
        value: "N2",
        ...from("asset"),
      });
      await refused(
        [
          sheet(
            "asset",
            "Title,Stands at,Serial,Nr\nCoil press,L2,S1,S1\nCoil pump,L2,S2,N2\n",
            { identify: 3, continues },
          ),
        ],
        {
          error: "identified_by_other_column",
          batch: 2,
          column: 2,
          ...from("asset"),
        },
      );
    });

    it("with only its headings renamed, is matched by number once the Admin says so", async () => {
      const first = await run(sheet("location", HALLS), sheet("asset", PUMPS));
      await rename(idOf(first, "A2"), "Coil pump, rebuilt");
      const halls = (choice: Choice = {}) =>
        sheet("location", "Tag,Title\nL1,Kiln Hall II\nL3,Dock\n", choice);
      const pumps = (choice: Choice = {}, more = "") =>
        sheet(
          "asset",
          `Tag,Title,Stands at,Serial no\nA1,Coil press II,L2,S1\nA2,Coil pump II,L2,S2\n${more}`,
          choice,
        );
      const files = ["assets.csv", "locations.csv"];
      const both: Kind[] = ["location", "asset"];
      await refused([halls()], unknown("location", first, files, both));
      await refused([pumps()], unknown("asset", first, files, both));

      const said = { continues: first.id };
      const again = await run(halls(said), pumps(said));
      assert.deepEqual(results(again.outcomes), [
        ["L1", "refreshed", "refreshed"],
        ["L3", "no_change", null],
        ["A1", "refreshed", "refreshed"],
        ["A2", "skipped", "edited"],
      ]);
      assert.deepEqual(
        again.missing.map((m) => [m.id, m.source_id]),
        [
          [idOf(first, "L2"), "L2"],
          [idOf(first, "A3"), "A3"],
        ],
      );
      assert.deepEqual([await total("location"), await total("asset")], [3, 3]);
      const names = async (id: string) =>
        (await rowOf("asset", idOf(first, id))).name;
      assert.deepEqual(
        [await names("A1"), await names("A2"), await names("A3")],
        ["Coil press II", "Coil pump, rebuilt", "Quench fan"],
      );

      // The source has used these columns now, so they need no answer.
      const later = await run(pumps({}, "A9,Hoist,L3,S9\n"));
      assert.deepEqual(results(later.outcomes), [
        ["A1", "no_change", null],
        ["A2", "skipped", "edited"],
        ["A9", "new", null],
      ]);
      assert.equal(await total("asset"), 4);
    });

    it("as a source of its own, has its own records, and finds them again", async () => {
      const first = await run(sheet("location", HALLS), sheet("asset", PUMPS));
      const before = [
        await rowOf("asset", idOf(first, "A1")),
        await rowOf("asset", idOf(first, "A2")),
      ];
      const { code } = await rowOf("location", idOf(first, "L2"));
      const file = (name: string, choice: Choice = {}) =>
        sheet(
          "asset",
          `Tag,Title,Stands at,Serial no\nA1,${name},${code},S1\nA2,Coil pump,${code},S2\n`,
          choice,
        );
      const own = await run(file("Coil press", { continues: null }));
      assert.equal(own.counts.new, 2);
      assert.equal(await total("asset"), 5);
      const same = await preview(file("Coil press"));
      assert.deepEqual(
        same.outcomes.map((o) => o.result),
        ["no_change", "no_change"],
      );
      const again = await run(file("Coil press II"));
      assert.deepEqual(results(again.outcomes), [
        ["A1", "refreshed", "refreshed"],
        ["A2", "no_change", null],
      ]);
      assert.equal(idOf(again, "A1"), idOf(own, "A1"));
      assert.equal(await total("asset"), 5);
      assert.deepEqual(
        [
          await rowOf("asset", idOf(first, "A1")),
          await rowOf("asset", idOf(first, "A2")),
        ],
        before,
      );
    });

    it("needs its identifying column, and leaves out only the rows that have no number", async () => {
      const first = await run(sheet("location", HALLS), sheet("asset", PUMPS));
      const same = "ID,Name,Location,Parent,Serial\n";
      const renamed = "Tag,Title,Stands at,Parent,Serial no\n";
      const rows = "A1,Coil press II,L2,,S1\n,Coil pump,L2,,S2\n";
      for (const [heads, choice] of [
        [same, {}],
        [renamed, {}],
        [renamed, { continues: first.id }],
        [renamed, { continues: null }],
      ] as const)
        await refused(
          [sheet("asset", heads + rows, { identify: null, ...choice })],
          { error: "needs_identifying_column", ...from("asset") },
        );
      for (const [heads, choice, name] of [
        [same, {}, "Coil press II"],
        [renamed, { continues: first.id }, "Coil press III"],
      ] as const) {
        const again = await run(
          sheet("asset", heads + rows.replace("Coil press II", name), choice),
        );
        assert.deepEqual(results(again.outcomes), [
          ["A1", "refreshed", "refreshed"],
          [null, "error", "source_id_missing"],
        ]);
        assert.equal((await rowOf("asset", idOf(first, "A1"))).name, name);
        assert.equal(await total("asset"), 3);
      }
    });

    it("said to continue a source, is refused when its identifying column is plainly another one", async () => {
      await run(sheet("location", HALLS));
      const first = await run(
        sheet(
          "asset",
          "ID,Name,Location,Nr\n1,Coil press,L2,7\n2,Coil pump,L2,1\n",
        ),
      );
      const second = await run(
        sheet("asset", "Tag,Title,Stands at\n1,Coil press II,L2\n", {
          continues: first.id,
        }),
      );
      const error = "identified_by_other_column";
      for (const { id: continues } of [first, second]) {
        // The same columns, and another one chosen. Its "1" is a chance match.
        await refused(
          [
            sheet(
              "asset",
              "ID,Name,Location,Nr\n1,Coil press,L2,7\n2,Coil pump,L2,1\n",
              { identify: 3, continues },
            ),
          ],
          { error, batch: 2, column: 0, ...from("asset") },
        );
        // The old identifying column is still there.
        await refused(
          [
            sheet("asset", "Key,Title,Stands at,ID\n1,Coil pump,L2,2\n", {
              continues,
            }),
          ],
          { error, batch: 2, column: 3, ...from("asset") },
        );
        // The column chosen was another one then.
        await refused(
          [
            sheet("asset", "Nr,Title,Stands at\n1,Coil pump,L2\n8,Saw,L2\n", {
              continues,
            }),
          ],
          {
            error,
            batch: 2,
            column: null,
            heading: "ID",
            ...from("asset"),
          },
        );
        // Either heading the source has used is its own, new records too.
        for (const heading of ["ID", "Tag"]) {
          const seen = await preview(
            sheet(
              "asset",
              `${heading},Title,Stands at\n1,Coil press II,L2\n9,Saw,L2\n`,
              { continues },
            ),
          );
          assert.deepEqual(results(seen.outcomes), [
            ["1", "no_change", null],
            ["9", "new", null],
          ]);
        }
      }
    });

    it("keeps ID-less locations and parents in their own system", async () => {
      const first = await run(
        sheet("location", "Name\nDock\n", { identify: null }),
        sheet("asset", "Name,Location\nPress,Dock\n", { identify: null }),
      );
      assert.equal(first.counts.new, 2);
      const dock = first.outcomes.find((o) => o.kind === "location")?.record_id;
      assert.ok(dock);
      const { code } = await rowOf("location", dock);
      await make("location", { name: "Yard" });
      const before = await database();
      const seen = await preview(
        sheet(
          "asset",
          `ID,Name,Location,Parent\nA1,Fan,Dock,\nA2,Guard,${code},Press\nA3,Pump,Yard,\nA4,Mill,${code},\n`,
          { continues: null, system: "other" },
        ),
      );
      assert.deepEqual(await database(), before);
      assert.deepEqual(results(seen.outcomes), [
        ["A1", "error", "ambiguous"],
        ["A2", "error", "ambiguous"],
        ["A3", "new", null],
        ["A4", "new", null],
      ]);
    });

    it("a file from the same system can name an ID-less location", async () => {
      const first = await run(
        sheet("location", "Name\nDock\n", { identify: null }),
      );
      const next = await run(
        sheet("asset", "ID,Name,Location\nA1,Fan,Dock\n", {
          continues: first.id,
        }),
      );
      const fan = await rowOf("asset", idOf(next, "A1"));
      assert.equal(fan.location_id, first.outcomes[0]?.record_id);
    });

    it("can't continue an import that had no identifying column", async () => {
      const plain = sheet("location", "Name,Ref\nHall,1\nBay,2\n", {
        identify: null,
      });
      const first = await run(plain);
      const renamed = (choice: Choice = {}) =>
        sheet("location", "Title,Tag\nHall,1\nBay,2\n", {
          identify: 1,
          ...choice,
        });
      await refused(
        [renamed()],
        unknown("location", first, ["locations.csv"], ["location"]),
      );
      for (const file of [
        renamed({ continues: first.id }),
        sheet("location", "Name,Ref\nHall,1\nBay,2\n", {
          identify: 1,
          continues: first.id,
        }),
      ])
        await refused([file], {
          error: "imported_without_ids",
          batch: 1,
          ...from("location"),
        });
      assert.equal((await preview(renamed({ continues: null }))).counts.new, 2);
    });

    it("beside a file that has its answer, still needs its own", async () => {
      const first = await run(sheet("location", HALLS));
      const beside = { file_name: "beside.csv" };
      const unclear = (source: string, fits: boolean) =>
        asked(
          source,
          ["location"],
          [
            option(
              first,
              "locations.csv",
              ["locations.csv"],
              ["location"],
              fits,
            ),
          ],
          { group: true, ...(fits && { suggested: 0 }) },
        );
      const strange = "Tag,Title\nX1,Annex\n";
      const answered = (choice: Choice) =>
        sheet("location", "Nr,Title\nL1,Kiln Hall\n", choice);
      for (const choice of [
        { continues: first.id },
        { continues: null, system: "new" },
      ])
        await refused(
          [answered(choice), sheet("location", strange, beside)],
          needed(unclear("beside.csv", false)),
        );
      // New, but not whether both are one system.
      await refused(
        [answered({ continues: null }), sheet("location", strange, beside)],
        needed(unclear("beside.csv", false), unclear("locations.csv", false)),
      );
      // One that fits the source can't come in as new beside a new source.
      await refused(
        [
          sheet("location", strange, { continues: null, system: "new" }),
          sheet("location", HALLS, beside),
        ],
        needed(unclear("beside.csv", true)),
      );
    });
  });

  describe("what a file says about a detail", () => {
    it("a blank in a mapped column clears it, and a column nobody mapped is left alone", async () => {
      const first = await run(
        sheet("location", HALLS),
        sheet(
          "asset",
          "ID,Name,Location,Parent,Serial,Make\nA1,Press,L2,,S1,Kuhn\nA2,Pump,L2,A1,S2,Kuhn\n",
        ),
      );
      const again = await run(
        sheet("asset", "ID,Name,Serial\nA1,Press,\nA2,Pump,S2\n"),
      );
      assert.deepEqual(results(again.outcomes), [
        ["A1", "refreshed", "refreshed"],
        ["A2", "no_change", null],
      ]);
      const press = await rowOf("asset", idOf(first, "A1"));
      assert.deepEqual([press.serial_number, press.make], [null, "Kuhn"]);
      assert.deepEqual(await wasBefore(again), [
        {
          record_id: press.id,
          kind: "asset",
          before: { serial_number: "S1" },
          hidden: false,
          edited_by: null,
        },
      ]);
      // A blank parent takes it out from under the press; its place stays.
      await run(sheet("asset", "ID,Name,Parent,Location\nA2,Pump,,\n"));
      const pump = await rowOf("asset", idOf(first, "A2"));
      assert.deepEqual(
        [pump.parent_id, pump.location_id],
        [null, idOf(first, "L2")],
      );
    });

    it("compares dates as days, each file in its own order", async () => {
      const heads = "ID,Name,Location,Installed\n";
      const west = (rows: string) =>
        sheet("asset", heads + rows, { order: "day", file_name: "west.csv" });
      const east = (rows: string) =>
        sheet("asset", heads + rows, { order: "month", file_name: "east.csv" });
      const first = await run(
        sheet("location", HALLS),
        west(
          "W1,Press,L2,03/04/2024\nW2,Ram,L2,29/02/2024\nW3,Saw,L2,31/12/2023\n",
        ),
        east("E1,Fan,L1,03/04/2024\nE2,Hoist,L1,12/31/2023\n"),
      );
      const again = await run(
        // The same day written another way is no change; the next day is one.
        west("W1,Press,L2,2024-04-03\nW2,Ram,L2,01/03/2024\nW3,Saw,L2,\n"),
        east("E1,Fan,L1,04/03/2024\nE2,Hoist,L1,12/31/2023\n"),
      );
      assert.deepEqual(
        again.outcomes.map((o) => [
          o.source_id,
          o.result,
          o.reason?.code === "refreshed" && o.reason.differences,
        ]),
        [
          [
            "E1",
            "refreshed",
            [{ field: "installed_on", hum: "2024-03-04", file: "2024-04-03" }],
          ],
          ["E2", "no_change", false],
          ["W1", "no_change", false],
          [
            "W2",
            "refreshed",
            [{ field: "installed_on", hum: "2024-02-29", file: "2024-03-01" }],
          ],
          [
            "W3",
            "refreshed",
            [{ field: "installed_on", hum: "2023-12-31", file: null }],
          ],
        ],
      );
      const { rows } = await h.pool.query(
        "SELECT installed_on::text AS day FROM asset WHERE id = ANY ($1::uuid[]) ORDER BY name",
        [["E1", "W2", "W3"].map((id) => idOf(first, id))],
      );
      assert.deepEqual(
        rows.map((r) => r.day),
        ["2024-04-03", "2024-03-01", null],
      );
      // Identical rows of two files are one record; differing ones are an error, never a guess.
      const twice = await preview(
        west("W1,Press,L2,03/04/2024\nW2,Ram,L2,01/03/2024\n"),
        east("W1,Press,L2,04/03/2024\nW2,Ram,L2,01/03/2024\n"),
      );
      assert.deepEqual(results(twice.outcomes), [
        ["W1", "no_change", null],
        ["W2", "error", "rows_differ"],
      ]);
    });

    it("a record left out on purpose is counted, written to by nobody and not missing", async () => {
      const heads = "ID,Name,Location,Make\n";
      const first = await run(
        sheet("location", HALLS),
        sheet(
          "asset",
          `${heads}A1,Press,L2,in\nA2,Pump,L2,in\nA3,Fan,L2,in\n`,
          {
            leaveOut: true,
          },
        ),
      );
      const before = await rowOf("asset", idOf(first, "A1"));
      const again = await run(
        sheet("asset", `${heads}A1,Press II,L2,out\nA2,Pump II,L2,in\n`, {
          leaveOut: true,
        }),
      );
      assert.deepEqual(results(again.outcomes), [
        ["A1", "left_out", "left_out"],
        ["A2", "refreshed", "refreshed"],
      ]);
      assert.deepEqual(
        again.missing.map((m) => m.source_id),
        ["A3"],
      );
      assert.deepEqual(await rowOf("asset", idOf(first, "A1")), before);
    });

    it("a row its kind column leaves out is left out, not missing", async () => {
      const first = await run(
        sheet("location", HALLS),
        sheet("asset", "ID,Name,Location\nA1,Press,L2\nA2,Pump,L2\n"),
      );
      const seen = await preview(
        sheet(
          "asset",
          "ID,Name,Location,What\nA1,Press,L2,Machine\nA2,Pump,L2,Skip\n",
          {
            split: {
              column: 3,
              choices: [
                { value: "Machine", kind: "asset" },
                { value: "Skip", kind: "left_out" },
              ],
            },
          },
        ),
      );
      assert.equal(first.counts.new, 5);
      assert.deepEqual([seen.counts.no_change, seen.counts.left_out], [1, 1]);
      assert.deepEqual(seen.missing, []);
    });
  });

  describe("what counts as changed in Hum", () => {
    const load = () => run(sheet("location", HALLS), sheet("asset", PUMPS));
    const newer = sheet("asset", PUMPS.replace("Coil press", "Coil press II"));
    const pressIn = ({ outcomes }: ImportPreview) => {
      const press = outcomes.find((o) => o.source_id === "A1");
      return press?.reason?.code === "edited"
        ? [press.result, press.reason.by, press.reason.name]
        : [press?.result];
    };

    it("one edit that was put back still counts, and a later import still skips it", async () => {
      const id = idOf(await load(), "A1");
      await rename(id, "Bay press");
      await rename(id, "Coil press");
      const same = await preview(sheet("asset", PUMPS));
      assert.deepEqual(same.outcomes[0]?.reason, {
        ...same.outcomes[0]?.reason,
        code: "edited",
        by: "person",
        differences: [],
      });
      // An import that skips it writes nothing, so it doesn't reset the edit.
      const skipped = await run(
        sheet("asset", `${PUMPS.replace("S1", "S9")}A4,Saw,L3,,\n`),
      );
      assert.equal(skipped.counts.skipped, 1);
      assert.deepEqual(pressIn(await preview(newer)), [
        "skipped",
        "person",
        "Ada Admin",
      ]);
    });

    it("comments, work orders and other records around it don't count", async () => {
      const id = idOf(await load(), "A1");
      await make("work_order", {
        title: "Replace the seal",
        work_type: "corrective",
        urgency: "normal",
        priority: 3,
        target_from: "2026-12-01T00:00:00Z",
        finish_by: "2026-12-31T00:00:00Z",
        asset_id: id,
      });
      await make("asset", {
        name: "Guard",
        location_id: (await rowOf("asset", id)).location_id,
        parent_id: id,
      });
      await ok(ada, "POST", "/api/comments", {
        id: randomUUID(),
        table: "asset",
        record: id,
        body: "Runs hot",
        mentions: [],
      });
      assert.deepEqual(pressIn(await preview(newer)), ["refreshed"]);
    });

    it("an agent, an integration, an automation rule and an accepted proposal each count, by name", async () => {
      const id = idOf(await load(), "A1");
      const program = async (name: string, kind: string) => {
        const added = parseAgentWithKey(
          await ok(ada, "POST", "/api/agents", {
            name,
            kind,
            acts_for_id: null,
            sites: [{ site_id: site, roles: ["Planner"] }],
            company_role: null,
          }),
        );
        return { id: added.agent.id, key: h.bearer(added.key.key) };
      };
      const bot = await program("Bay Bot", "agent");
      const watch = await program("Line Watch", "integration");
      const write = (actor: string, model: string, rule?: string) =>
        withActor(h.pool, actor, async (tx) => {
          if (rule)
            await setAuditContext(tx, {
              source: {
                kind: "automation_rule",
                id: randomUUID(),
                name: rule,
                by: { personId: h.admin, role: null },
              },
            });
          await updateRecord(tx, "asset", id, { model });
        });
      await write(bot.id, "M1");
      assert.deepEqual(pressIn(await preview(newer)), [
        "skipped",
        "agent",
        "Bay Bot",
      ]);
      await write(watch.id, "M2");
      assert.deepEqual(pressIn(await preview(newer)), [
        "skipped",
        "integration",
        "Line Watch",
      ]);
      await write("system:automation", "M3", "Hot bearing");
      assert.deepEqual(pressIn(await preview(newer)), [
        "skipped",
        "automation_rule",
        "Hot bearing",
      ]);

      const { proposal } = (await ok(bot.key, "PATCH", `/api/assets/${id}`, {
        model: "M4",
        reason: "Read off the plate",
      })) as { proposal: { id: string } };
      // Waiting, it has changed nothing.
      assert.deepEqual(pressIn(await preview(newer))[1], "automation_rule");
      const path = `/api/agent-proposals/${proposal.id}`;
      const { seen } = parseAgentProposalDetail(
        await ok(ada, "GET", path),
      ).proposal;
      await ok(ada, "POST", `${path}/confirm`, { seen });
      skew += REVIEW_UNDO_GRACE_MS + 60_000;
      await services(
        h.appPool,
        undefined,
        undefined,
        now,
      ).agentProposals.finalizeDue();
      assert.equal((await rowOf("asset", id)).model, "M4");
      assert.deepEqual(pressIn(await preview(newer)), [
        "skipped",
        "proposal",
        "Ada Admin",
      ]);
    });
  });

  describe("places", () => {
    it("moves assets to a place and a parent that came in from another file of the same import", async () => {
      const first = await run(sheet("location", HALLS), sheet("asset", PUMPS));
      const again = await run(
        sheet("location", `${HALLS}L4,Annex,L3\n`),
        sheet(
          "asset",
          "ID,Name,Location,Parent,Serial\nA9,Press line,L4,,\nA1,Coil press,L4,A9,S1\nA2,Coil pump,,A1,S2\n",
        ),
      );
      assert.deepEqual(results(again.outcomes.slice(4)), [
        ["A9", "new", null],
        ["A1", "refreshed", "refreshed"],
        ["A2", "refreshed", "refreshed"],
      ]);
      const [press, pump] = [idOf(first, "A1"), idOf(first, "A2")];
      const annex = idOf(again, "L4");
      const places = [await rowOf("asset", press), await rowOf("asset", pump)];
      assert.deepEqual(
        places.map((r) => [r.location_id, r.parent_id]),
        [
          [annex, idOf(again, "A9")],
          [annex, press],
        ],
      );
      const bay = idOf(first, "L2");
      assert.deepEqual(
        (await wasBefore(again)).map((r) => [r.record_id, r.before]),
        [
          [press, { parent: null, location: bay }],
          [pump, { location: bay }],
        ],
      );
      const { rows: moves } = await h.pool.query(
        `SELECT asset_id, kind, from_location_id, to_location_id, from_parent_id,
                to_parent_id, actor_name, role
         FROM asset_event WHERE site_id = $1 ORDER BY sync_seq`,
        [site],
      );
      const moved = {
        kind: "move",
        from_location_id: bay,
        to_location_id: annex,
        actor_name: "Ada Admin",
        role: "Admin",
      };
      assert.deepEqual(moves, [
        {
          ...moved,
          asset_id: press,
          from_parent_id: null,
          to_parent_id: idOf(again, "A9"),
        },
        {
          ...moved,
          asset_id: pump,
          from_parent_id: press,
          to_parent_id: press,
        },
      ]);
    });

    it("never moves an asset away from one under it that stays put", async () => {
      const first = await run(sheet("location", HALLS), sheet("asset", PUMPS));
      await rename(idOf(first, "A2"), "Coil pump, rebuilt");
      const before = await everything();
      const away = PUMPS.replaceAll(",L2,", ",L3,");
      const seen = await preview(sheet("asset", away));
      assert.deepEqual(results(seen.outcomes), [
        ["A1", "error", "child_elsewhere"],
        ["A2", "skipped", "edited"],
        ["A3", "no_change", null],
      ]);
      // Not in the file, it stays put as well.
      const alone = await preview(
        sheet(
          "asset",
          "ID,Name,Location,Parent,Serial\nA1,Coil press,L3,,S1\n",
        ),
      );
      assert.deepEqual(results(alone.outcomes), [
        ["A1", "error", "child_elsewhere"],
      ]);
      assert.deepEqual(await everything(), before);
    });

    it("turns a tree over, and refuses a loop that what stays would close", async () => {
      const first = await run(sheet("location", HALLS));
      const [hall, bay] = [idOf(first, "L1"), idOf(first, "L2")];
      const loop = await preview(
        sheet("location", "ID,Name,Parent\nL1,Kiln Hall,L2\n"),
      );
      assert.deepEqual(results(loop.outcomes), [
        ["L1", "error", "parent_loop"],
      ]);
      await run(
        sheet("location", "ID,Name,Parent\nL1,Kiln Hall,L2\nL2,Coil Bay,\n"),
      );
      assert.deepEqual(
        [
          (await rowOf("location", hall)).parent_id,
          (await rowOf("location", bay)).parent_id,
        ],
        [bay, null],
      );
    });

    it("refuses a loop that a new record would close", async () => {
      await run(sheet("location", "ID,Name,Parent\nL1,Hall,\nL2,Bay,L1\n"));
      const seen = await preview(
        sheet("location", "ID,Name,Parent\nL1,Hall,L9\nL9,Annex,L2\n"),
      );
      assert.deepEqual(results(seen.outcomes), [
        ["L1", "error", "parent_loop"],
        ["L9", "new", null],
      ]);
    });

    it("writes one under a place only Hum holds after what that place sat under", async () => {
      const first = await run(
        sheet("location", "ID,Name,Parent\nL1,Hall,\nL2,Bay,L3\nL3,Annex,L1\n"),
      );
      // L2 isn't in the file and still sits under L3, which leaves L1 now.
      const again = await run(
        sheet("location", "ID,Name,Parent\nL1,Hall,L2\nL3,Annex,\n"),
      );
      assert.equal(again.counts.refreshed, 2);
      const [hall, bay, annex] = ["L1", "L2", "L3"].map((id) =>
        idOf(first, id),
      );
      const { rows } = await h.pool.query(
        "SELECT id, parent_id FROM location WHERE site_id = $1",
        [site],
      );
      assert.deepEqual(
        new Map(rows.map((r) => [r.id, r.parent_id])),
        new Map([
          [hall, bay],
          [bay, annex],
          [annex, null],
        ]),
      );
    });

    it("whatever trees the files and Hum hold, Hum can write all that its preview says", async () => {
      const seeds = Array.from({ length: 16 }, (_, i) => i + 1);
      const seen = new Set<string>();
      for (const seed of seeds) {
        site = await newSite();
        const random = randomFrom(seed);
        const pick = <T>(of: readonly T[]): T =>
          of[Math.floor(random() * of.length)] as T;
        const places = ["L1", "L2", "L3"];
        const assets = ["A1", "A2", "A3", "A4", "A5"];
        const some = (of: readonly string[]) =>
          of.filter((id) => id.endsWith("1") || random() < 0.7);
        const files = () => {
          const mapped = random() < 0.7;
          const rows = some(assets).map((id) =>
            [
              id,
              pick(["Press", "Pump"]),
              ...(mapped
                ? [pick([...places, ""]), pick([...assets, "", "", ""])]
                : []),
            ].join(","),
          );
          return [
            sheet(
              "location",
              `ID,Name,Parent\n${some(places)
                .map((id) => `${id},Hall ${id},${pick([...places, "", ""])}`)
                .join("\n")}\n`,
            ),
            sheet(
              "asset",
              `ID,Name${mapped ? ",Location,Parent" : ""}\n${rows.join("\n")}\n`,
            ),
          ];
        };
        for (let step = 0; step < 8; step++) {
          const set = files();
          const { digest, outcomes } = await preview(...set);
          const { status, body } = await confirm(set, digest);
          const why = `seed ${seed}, step ${step}: ${JSON.stringify(body)}`;
          for (const o of outcomes) seen.add(o.reason?.code ?? o.result);
          if (status !== 201) {
            assert.equal(body.error, "nothing_new", why);
            continue;
          }
          const report = parseImportReport(body);
          const { rows } = await h.pool.query<{ id: string; parent: boolean }>(
            `SELECT a.id, EXISTS (SELECT 1 FROM asset c WHERE c.parent_id = a.id
               AND c.state <> 'retired') AS parent
             FROM asset a WHERE a.site_id = $1 AND a.deleted_at IS NULL
               AND a.undone_at IS NULL AND a.state <> 'retired' ORDER BY a.code`,
            [site],
          );
          const one = rows.length > 0 ? pick(rows) : null;
          if (one && random() < 0.3) await rename(one.id, `By hand ${step}`);
          const leaf = rows.find((r) => !r.parent);
          if (leaf && random() < 0.3) await retire(leaf.id);
          if (report.counts.refreshed === 0 && random() < 0.5)
            await undo(report);
        }
      }
      for (const code of [
        "refreshed",
        "edited",
        "child_elsewhere",
        "parent_loop",
        "parent_elsewhere",
        "parent_retired",
      ])
        assert.ok(seen.has(code), code);
    });

    it("refuses a Retired parent, and an asset that isn't where its parent is", async () => {
      const first = await run(sheet("location", HALLS), sheet("asset", PUMPS));
      await retire(idOf(first, "A3"));
      const heads = "ID,Name,Location,Parent,Serial\n";
      const seen = await preview(
        sheet(
          "asset",
          `${heads}A1,Coil press,L2,,S1\nA2,Coil pump,L3,A1,S2\nA8,Belt,L1,A3,\n`,
        ),
      );
      assert.deepEqual(results(seen.outcomes), [
        ["A1", "no_change", null],
        ["A2", "error", "parent_elsewhere"],
        ["A8", "error", "parent_retired"],
      ]);
    });
  });

  describe("a record an undo kept", () => {
    const load = () => run(sheet("location", HALLS), sheet("asset", PUMPS));

    it("comes back with the newer file's details and place, still Retired, and the trail says so", async () => {
      const first = await load();
      const [pump, press, bay, hall, dock] = [
        ...["A2", "A1", "L2", "L1", "L3"].map((id) => idOf(first, id)),
      ];
      assert.ok(pump && press && bay && hall && dock);
      await rename(press, "Bay press");
      await retire(pump);
      const { kept } = await undo(first);
      assert.deepEqual(
        kept.map((k) => k.id).sort(),
        [pump, press, bay, hall].sort(),
      );
      const hidden = await rowOf("asset", pump);

      const again = await run(
        sheet("location", HALLS),
        sheet(
          "asset",
          PUMPS.replaceAll(",L2,", ",L3,").replace("Coil pump", "Coil pump II"),
        ),
      );
      assert.deepEqual(results(again.outcomes), [
        ["L1", "refreshed", "refreshed"],
        ["L2", "refreshed", "refreshed"],
        ["L3", "new", null],
        ["A1", "refreshed", "refreshed"],
        ["A2", "refreshed", "refreshed"],
        ["A3", "new", null],
      ]);
      assert.ok(
        again.outcomes.every(
          ({ reason }) => reason?.code !== "refreshed" || reason.revived,
        ),
      );
      const back = await rowOf("asset", pump);
      assert.deepEqual(
        [back.undone_at, back.name, back.state, back.location_id, back.code],
        [null, "Coil pump II", "retired", idOf(again, "L3"), hidden.code],
      );
      const images = new Map(
        (await wasBefore(again)).map((r) => [r.record_id, r]),
      );
      assert.equal(images.size, 4);
      assert.deepEqual(images.get(hall), {
        record_id: hall,
        kind: "location",
        before: {},
        hidden: true,
        edited_by: null,
      });
      assert.deepEqual(images.get(press), {
        record_id: press,
        kind: "asset",
        before: { name: "Bay press", location: bay },
        hidden: true,
        edited_by: "person",
      });
      const { rows } = await h.pool.query(
        `SELECT undone_at = $2 AS same FROM import_batch_refresh
         WHERE batch_id = $1 AND record_id = $3`,
        [again.id, hidden.undone_at, pump],
      );
      assert.equal(rows.length, 1);
      const { entries } = parseAuditPage(
        await ok(ada, "GET", `/api/sites/${site}/audit?source=Import`),
      );
      assert.ok(
        entries.some(
          (e) =>
            e.action === "Brought back by an import" && e.name === "Kiln Hall",
        ),
      );
      // Its old number still finds it, and the edit from before is settled.
      const third = await preview(sheet("asset", PUMPS));
      assert.deepEqual(results(third.outcomes)[0], [
        "A1",
        "refreshed",
        "refreshed",
      ]);
    });

    it("one not in the file stays hidden, and nothing goes under it", async () => {
      const first = await load();
      await retire(idOf(first, "A2"));
      await undo(first);
      const seen = await preview(
        sheet("location", "ID,Name,Parent\nL3,Dock,\n"),
        sheet("asset", "ID,Name,Location,Parent,Serial\nA2,Coil pump,L3,,S2\n"),
      );
      assert.deepEqual(
        seen.missing.map((m) => [m.source_id, m.hidden]),
        [
          ["L1", true],
          ["L2", true],
          ["A1", true],
        ],
      );
      assert.deepEqual(results(seen.outcomes), [
        ["L3", "new", null],
        ["A2", "refreshed", "refreshed"],
      ]);
      const under = await preview(
        sheet("asset", "ID,Name,Location\nA2,Coil pump,L2\n"),
      );
      assert.deepEqual(results(under.outcomes), [["A2", "error", "unknown"]]);
      const keeps = await preview(sheet("asset", "ID,Name\nA2,Coil pump\n"));
      assert.deepEqual(results(keeps.outcomes), [["A2", "error", "unknown"]]);
    });
  });

  describe("confirming", () => {
    const newer = sheet("asset", PUMPS.replace("Coil press", "Coil press II"));
    async function ready() {
      const first = await run(sheet("location", HALLS), sheet("asset", PUMPS));
      return {
        press: idOf(first, "A1"),
        digest: (await preview(newer)).digest,
      };
    }
    const batches = () =>
      count(
        h.pool,
        "SELECT count(*) AS n FROM import_batch WHERE site_id = $1",
        [site],
      );

    it("after someone edits what it would refresh, it writes nothing and shows the new preview", async () => {
      const { press, digest } = await ready();
      await rename(press, "Bay press");
      const before = await everything();
      const sent = await confirm([newer], digest);
      assert.equal(sent.status, 409);
      assert.equal(sent.body.error, "preview_changed");
      const seen = parseImportPreview(sent.body.preview);
      assert.deepEqual(results(seen.outcomes)[0], ["A1", "skipped", "edited"]);
      assert.deepEqual(await everything(), before);
    });

    it("an edit under way when it is confirmed finishes first, and wins", async () => {
      const { press, digest } = await ready();
      let sent: ReturnType<typeof confirm> | undefined;
      await withActor(h.pool, h.admin, async (tx) => {
        await updateRecord(tx, "asset", press, { name: "Bay press" });
        sent = confirm([newer], digest);
        await waiting();
      });
      const answer = await sent;
      assert.equal(answer?.status, 409);
      assert.equal(answer.body.error, "preview_changed");
      assert.equal((await rowOf("asset", press)).name, "Bay press");
      assert.equal(await batches(), 1);
    });

    it("an edit sent while it writes waits, lands on the refreshed record and stays", async () => {
      const { press, digest } = await ready();
      const client = await h.pool.connect();
      let sent: ReturnType<typeof confirm>;
      let edit: ReturnType<typeof rename>;
      try {
        await client.query("BEGIN");
        // Stops the import once it holds its records, before it writes any.
        await client.query("LOCK TABLE import_batch_refresh IN SHARE MODE");
        sent = confirm([newer], digest);
        await waiting();
        edit = rename(press, "Bay press");
        for (;;) {
          const held = await count(
            h.pool,
            `SELECT count(*) AS n FROM pg_stat_activity
             WHERE datname = current_database() AND wait_event_type = 'Lock'`,
          );
          if (held > 1) break;
          await new Promise((done) => setTimeout(done, 10));
        }
      } finally {
        await client.query("COMMIT");
        client.release();
      }
      assert.equal((await sent).status, 201);
      await edit;
      assert.equal((await rowOf("asset", press)).name, "Bay press");
      const { rows } = await h.pool.query(
        `SELECT coalesce(source, 'person') AS source, after_value ->> 'name' AS name
         FROM audit_entry WHERE record_id = $1 AND action = 'update' ORDER BY id`,
        [press],
      );
      assert.deepEqual(rows, [
        { source: "import", name: "Coil press II" },
        { source: "person", name: "Bay press" },
      ]);
      assert.deepEqual(results((await preview(newer)).outcomes)[0], [
        "A1",
        "skipped",
        "edited",
      ]);
    });

    it("sent twice at once and once more later, it writes once", async () => {
      const { press, digest } = await ready();
      const id = randomUUID();
      const version = (await rowOf("asset", press)).version;
      const both = await Promise.all([
        confirm([newer], digest, id),
        confirm([newer], digest, id),
      ]);
      const late = await confirm([newer], digest, id);
      for (const { body } of [...both, late])
        assert.deepEqual(body, both[0]?.body);
      assert.equal((await rowOf("asset", press)).version, version + 1);
      assert.equal(await batches(), 2);
    });

    it("a failure half-way puts everything back, and says nothing to anyone", async () => {
      const { digest } = await ready();
      const before = await everything();
      const quiet = await noise();
      await h.pool.query(`CREATE FUNCTION fail_1497() RETURNS trigger LANGUAGE plpgsql
        AS $$ BEGIN RAISE EXCEPTION 'out of disk'; END $$`);
      await h.pool.query(`CREATE TRIGGER fail_1497 BEFORE INSERT ON import_batch_row
        FOR EACH STATEMENT EXECUTE FUNCTION fail_1497()`);
      try {
        assert.equal(
          (await confirm([newer], digest).catch(() => null))?.status ?? 500,
          500,
        );
      } finally {
        await h.pool.query("DROP TRIGGER fail_1497 ON import_batch_row");
        await h.pool.query("DROP FUNCTION fail_1497()");
      }
      assert.deepEqual(await everything(), before);
      assert.deepEqual(await noise(), quiet);
      assert.equal((await confirm([newer], digest)).status, 201);
    });

    it("a phone's unsent edit to a refreshed detail goes to a person", async () => {
      const first = await run(sheet("location", HALLS), sheet("asset", PUMPS));
      const press = idOf(first, "A1");
      const tess = await h.person("Tess Tech");
      await make("site_member", { person_id: tess, roles: ["Manager"] });
      const phone = await h.device(tess, randomUUID());
      await phone.engine.syncUntilDrained();
      phone.store.update("asset", press, { serial_number: "S-phone" });
      await run(sheet("asset", PUMPS.replace("S1", "S-file")));
      await phone.engine.syncUntilDrained();
      assert.equal((await rowOf("asset", press)).serial_number, "S-file");
      const held = await h.pool.query(
        "SELECT record_id, field, client_value, status FROM sync_conflict WHERE id = ANY ($1::uuid[])",
        [await conflictsBy(h.pool, tess)],
      );
      assert.deepEqual(held.rows, [
        {
          record_id: press,
          field: "serial_number",
          client_value: "S-phone",
          status: "open",
        },
      ]);
    });
  });

  describe("the model and Hum, side by side", () => {
    type Line = {
      id: string;
      name: string;
      note?: string;
      place?: string;
      under?: string;
      omit?: boolean;
      error?: boolean;
    };
    type Set = { location?: Line[]; asset?: Line[] };

    /** Runs each step on `ImportModel` and on the real routes, and compares both. */
    class Pair {
      readonly model = new ImportModel();
      /** Model id to Hum id, by source and old number. */
      readonly ids = new Map<number, { kind: Kind; id: string }>();
      /** The files each plant's came in as, by plant and kind. */
      readonly #last = new Map<
        string,
        { continues: string; continues_file: string }[]
      >();
      readonly #named: boolean;

      constructor(named: boolean) {
        this.#named = named;
      }

      find(source: string, id: string): number {
        const entry = this.model
          .all()
          .find((e) => e.source === source && e.sourceId === id);
        assert.ok(entry, `${id} of ${source}`);
        return entry.id;
      }

      #files(source: string, set: Set, joint = false): Sent[] {
        const cells = (kind: Kind, line: Line) =>
          kind === "location"
            ? [line.id, line.error ? "" : line.name, line.under ?? ""]
            : [
                line.id,
                line.error ? "" : line.name,
                line.place ?? "",
                line.under ?? "",
                line.note ?? "",
                line.omit ? "out" : "",
              ];
        const heads = {
          location: "ID,Name,Parent",
          asset: "ID,Name,Location,Parent,Serial,Make",
        };
        return (["location", "asset"] as const).flatMap((kind) => {
          const lines = set[kind];
          if (!lines) return [];
          const csv = [
            heads[kind],
            ...lines.map((l) => cells(kind, l).join(",")),
          ].join("\n");
          const said = (["location", "asset"] as const)
            .toSorted((a) => (a === kind ? -1 : 1))
            .flatMap((k) => this.#last.get(`${source}:${k}`)?.at(-1) ?? []);
          return sheet(kind, csv, {
            leaveOut: kind === "asset",
            ...(this.#named &&
              (said[0] ?? {
                continues: null,
                ...(joint && { system: source }),
              })),
          });
        });
      }

      #sent(source: string, kind: string, continues: string, file: string) {
        const key = `${source}:${kind}`;
        this.#last.set(key, [
          ...(this.#last.get(key) ?? []),
          { continues, continues_file: file },
        ]);
      }

      #rows(set: Set): MappedRow[] {
        return (["location", "asset"] as const).flatMap((kind) =>
          (set[kind] ?? []).map((l) => ({
            sourceId: l.id,
            details: { title: l.name, note: l.note ?? "" },
            attributes:
              kind === "asset"
                ? ({ kind, retired: false } as const)
                : ({ kind } as const),
            links: [
              ...(l.place
                ? [{ kind: "location" as const, sourceId: l.place }]
                : []),
              ...(l.under ? [{ kind, sourceId: l.under }] : []),
            ],
            ...(l.omit ? { omit: true } : {}),
            ...(l.error ? { error: "no name" } : {}),
          })),
        );
      }

      /** Both plants' files in one import, which the model takes one after the other. */
      async loadBoth(
        sets: Record<"Plant A" | "Plant B", Set>,
        turned: boolean,
      ) {
        const plants = ["Plant A", "Plant B"] as const;
        const files = plants.flatMap((source) =>
          this.#files(source, sets[source], true).map((f) => ({
            ...f,
            file_name: `${source} ${f.file_name}`,
          })),
        );
        if (turned) files.reverse();
        const shown = await preview(...files);
        const said = plants.map((source) => {
          const loaded = this.model.load(
            source,
            true,
            this.#rows(sets[source]),
            h.admin,
          );
          assert.ok(loaded.kind === "imported");
          return { source, loaded };
        });
        const of = (source: string) =>
          shown.outcomes.flatMap((o, at) =>
            o.origins?.[0]?.source.startsWith(source) ? [{ ...o, at }] : [],
          );
        for (const { source, loaded } of said)
          assert.deepEqual(
            of(source).map((o) => o.result),
            loaded.outcomes.map((o) => WORD[o.kind]),
          );
        assert.deepEqual(
          shown.missing.map((m) => m.id).sort(),
          said
            .flatMap(({ source, loaded }) =>
              loaded.missing.filter(
                (id) => this.model.get(id).attributes.kind in sets[source],
              ),
            )
            .map((id) => this.#hum(id).id)
            .sort(),
        );
        const sent = await confirm(files, shown.digest);
        if (sent.body.error === "nothing_new") {
          for (const { loaded } of said.toReversed())
            this.model.undo(loaded.batch, h.admin);
          return null;
        }
        assert.equal(sent.status, 201, JSON.stringify(sent.body));
        const report = parseImportReport(sent.body);
        for (const { source, loaded } of said)
          for (const [i, o] of loaded.outcomes.entries()) {
            const row = report.outcomes[of(source)[i]?.at ?? -1];
            if (o.kind !== "new") continue;
            assert.ok(
              row?.record_id &&
                row.kind &&
                row.kind !== "part" &&
                row.kind !== "person" &&
                row.kind !== "work_order",
            );
            this.ids.set(o.id, { kind: row.kind, id: row.record_id });
          }
        for (const { source, loaded } of said) {
          const its = of(source);
          for (const kind of Object.keys(sets[source]) as Kind[])
            if (
              loaded.outcomes.some(
                (o, i) =>
                  (o.kind === "new" || o.kind === "refreshed") &&
                  its[i]?.kind === kind,
              )
            )
              this.#sent(source, kind, report.id, `${source} ${kind}s.csv`);
        }
        const batch = this.model.join(said.map(({ loaded }) => loaded.batch));
        await this.same();
        return { batch, report };
      }

      async load(set: Set, source = "Plant A") {
        const files = this.#files(source, set);
        const shown = await preview(...files);
        const sourceOf = new Map(
          this.model.all().map((e) => [e.id, e.sourceId]),
        );
        const loaded = this.model.load(source, true, this.#rows(set), h.admin);
        assert.ok(loaded.kind === "imported");
        assert.deepEqual(
          shown.outcomes.map((o) => [o.source_id, o.result]),
          loaded.outcomes.map((o, i) => [
            [...(set.location ?? []), ...(set.asset ?? [])][i]?.id,
            WORD[o.kind],
          ]),
        );
        const kinds = Object.keys(set);
        assert.deepEqual(
          shown.missing.map((m) => m.source_id).sort(),
          loaded.missing
            // The model lists every kind of the source; Hum the kinds sent.
            .filter((id) => kinds.includes(this.model.get(id).attributes.kind))
            .map((id) => sourceOf.get(id))
            .sort(),
        );
        for (const [i, o] of loaded.outcomes.entries()) {
          const reason = shown.outcomes[i]?.reason;
          if (o.kind !== "skipped") continue;
          assert.ok(reason?.code === "edited");
          assert.equal(EDITOR[o.by], reason.by);
          assert.equal(o.differences.length > 0, reason.differences.length > 0);
        }

        const sent = await confirm(files, shown.digest);
        if (sent.body.error === "nothing_new") {
          assert.ok(
            loaded.outcomes.every(
              (o) => o.kind !== "new" && o.kind !== "refreshed",
            ),
          );
          this.model.undo(loaded.batch, h.admin);
          return null;
        }
        assert.equal(sent.status, 201, JSON.stringify(sent.body));
        const report = parseImportReport(sent.body);
        for (const [i, o] of loaded.outcomes.entries()) {
          const row = report.outcomes[i];
          if (o.kind !== "new") continue;
          assert.ok(
            row?.record_id &&
              row.kind &&
              row.kind !== "part" &&
              row.kind !== "person" &&
              row.kind !== "work_order",
          );
          this.ids.set(o.id, { kind: row.kind, id: row.record_id });
        }
        for (const kind of kinds) {
          const written = loaded.outcomes.some(
            (o, i) =>
              (o.kind === "new" || o.kind === "refreshed") &&
              report.outcomes[i]?.kind === kind,
          );
          if (!written) continue;
          this.#sent(source, kind, report.id, `${kind}s.csv`);
        }
        await this.same();
        return { batch: loaded.batch, report };
      }

      async edit(
        id: number,
        by: Editor,
        title: string,
        links?: readonly number[],
      ) {
        this.model.edit(id, by, { title }, undefined, links);
        const { kind, id: record } = this.#hum(id);
        if (by === "person") {
          await rename(record, title, kind);
          const to = links?.map((link) => this.#hum(link));
          if (!to) return;
          const { location_id, parent_id } = await rowOf("asset", record);
          const at = (of: Kind) => to.find((t) => t.kind === of)?.id ?? null;
          await ok(ada, "POST", `/api/assets/${record}/move`, {
            from: { location_id, parent_id },
            to: { location_id: at("location"), parent_id: at("asset") },
          });
          return;
        }
        const actor =
          by === "agent" || by === "integration"
            ? await programs(by)
            : "system:automation";
        await withActor(h.pool, actor, async (tx) => {
          if (by === "automation")
            await setAuditContext(tx, {
              source: {
                kind: "automation_rule",
                id: randomUUID(),
                name: "Rename on scan",
                by: { personId: h.admin, role: null },
              },
            });
          await updateRecord(tx, kind, record, { name: title });
        });
      }

      async retire(id: number) {
        this.model.edit(id, "person", {}, { kind: "asset", retired: true });
        await retire(this.#hum(id).id);
      }

      /** Whether it is undone. When something stops it, both name the same records and stay as they were. */
      async undo(done: { batch: number; report: ImportReport }) {
        const said = this.model.undo(done.batch, h.admin);
        const path = `${imports()}/${done.report.id}/undo`;
        const plan = parseImportUndo(await ok(ada, "GET", path));
        const idsOf = (entries: readonly number[]) =>
          entries.map((id) => this.#hum(id).id).sort();
        if (said.kind === "blocked") {
          assert.ok(plan.state === "blocked", JSON.stringify(plan));
          assert.deepEqual(
            plan.dependents.flatMap((d) => d.records.map((r) => r.id)).sort(),
            idsOf(said.dependents.map(Number)),
          );
          await this.same();
          return false;
        }
        assert.ok(
          plan.state === "ready" && said.kind === "undone",
          JSON.stringify([plan, said]),
        );
        const report = parseImportReport(
          await ok(ada, "POST", path, { digest: plan.digest }),
        );
        assert.deepEqual(report.kept.map((k) => k.id).sort(), idsOf(said.kept));
        assert.equal(plan.removed, said.removed.length);
        assert.equal(plan.refreshes?.restored ?? 0, said.restored.length);
        assert.deepEqual(
          (plan.refreshes?.edited ?? []).map((r) => r.id).sort(),
          idsOf(said.edited),
        );
        assert.equal(report.refreshes?.restored, plan.refreshes?.restored);
        assert.deepEqual(
          report.refreshes?.edited.map((r) => r.id).sort(),
          plan.refreshes?.edited.map((r) => r.id).sort(),
        );
        for (const [key, ids] of this.#last)
          if (
            !said.kept.some((id) => key.startsWith(this.model.get(id).source))
          )
            this.#last.set(
              key,
              ids.filter(({ continues }) => continues !== done.report.id),
            );
        await this.same();
        return true;
      }

      #hum(id: number) {
        const at = this.ids.get(id);
        assert.ok(at, `record ${id}`);
        return at;
      }

      /** Every record: its details, its links, whether it is hidden and who last edited it. */
      async same() {
        const entries = this.model.all();
        const { rows } = await h.pool.query(
          `SELECT id, name, coalesce(serial_number, '') AS note,
                  array_remove(ARRAY[location_id, parent_id], NULL)::text[] AS links,
                  undone_at IS NOT NULL AS undone
           FROM asset WHERE site_id = $1 AND deleted_at IS NULL
           UNION ALL SELECT id, name, '', array_remove(ARRAY[parent_id], NULL)::text[],
                  undone_at IS NOT NULL
           FROM location WHERE site_id = $1 AND deleted_at IS NULL`,
          [site],
        );
        const byId = (a: { id: string }, b: { id: string }) =>
          a.id < b.id ? -1 : 1;
        const ids = rows.map((r) => r.id);
        const edits = new Map([
          ...(await editsSince(h.pool, "asset", ids)),
          ...(await editsSince(h.pool, "location", ids)),
        ]);
        assert.deepEqual(
          rows
            .map((r) => ({ ...r, edited: edits.get(r.id)?.by ?? null }))
            .sort(byId),
          entries
            .map((e) => ({
              id: this.#hum(e.id).id,
              name: e.details.title,
              note: e.details.note,
              links: e.links.map((link) => this.#hum(link).id),
              undone: e.undone,
              edited: e.edit && EDITOR[e.edit.by],
            }))
            .sort(byId),
        );
      }
    }

    const WORD = {
      new: "new",
      refreshed: "refreshed",
      matched: "no_change",
      skipped: "skipped",
      "left out": "left_out",
      error: "error",
    } as const;
    const EDITOR = {
      person: "person",
      "accepted proposal": "proposal",
      agent: "agent",
      integration: "integration",
      automation: "automation_rule",
    } as const;
    const made = new Map<string, string>();
    async function programs(kind: "agent" | "integration") {
      const known = made.get(kind);
      if (known) return known;
      const { agent } = parseAgentWithKey(
        await ok(ada, "POST", "/api/agents", {
          name: `Model ${kind}`,
          kind,
          acts_for_id: null,
          sites: [{ site_id: site, roles: ["Planner"] }],
          company_role: null,
        }),
      );
      made.set(kind, agent.id);
      return agent.id;
    }

    const L = (id: string, name: string, under?: string): Line => ({
      id,
      name,
      under,
    });
    const A = (id: string, name: string, more: Partial<Line> = {}): Line => ({
      id,
      name,
      place: "L1",
      ...more,
    });

    it("new, refreshed, matched, skipped, missing, left out and errors, then new links across files", async () => {
      const pair = new Pair(false);
      await pair.load({
        location: [L("L1", "Hall"), L("L2", "Bay", "L1")],
        asset: [
          A("A1", "Press"),
          A("A2", "Pump", { under: "A1", note: "S2" }),
          A("A3", "Fan"),
          A("A4", "Saw"),
          A("A5", "Belt"),
        ],
      });
      await pair.edit(pair.find("Plant A", "A3"), "person", "Fan, rebuilt");
      await pair.load({
        location: [L("L1", "Hall"), L("L2", "Bay"), L("L3", "Annex", "L2")],
        asset: [
          A("A9", "Line", { place: "L3" }),
          A("A1", "Press", { place: "L3", under: "A9" }),
          A("A2", "Pump II", { place: "L3", under: "A1", note: "" }),
          A("A3", "Fan II"),
          A("A4", "Saw", { omit: true }),
          A("A7", "Broken", { error: true }),
        ],
      });
    });

    it("every way to change a record keeps it, even when it was put back", async () => {
      const pair = new Pair(false);
      const ids = ["A1", "A2", "A3", "A4"];
      const names = ["person", "agent", "integration", "automation"] as const;
      const file = (suffix: string) => ({
        location: [L("L1", "Hall")],
        asset: [...ids, "A5"].map((id) => A(id, `Unit ${id}${suffix}`)),
      });
      await pair.load(file(""));
      for (const [i, by] of names.entries()) {
        const id = pair.find("Plant A", ids[i] ?? "");
        await pair.edit(id, by, `Changed by ${by}`);
        if (i % 2) await pair.edit(id, by, `Unit ${ids[i]}`);
      }
      await pair.load(file(" II"));
      await pair.load(file(" III"));
    });

    it("a second source with the same numbers has its own records", async () => {
      const pair = new Pair(true);
      const file = (suffix: string) => ({
        location: [L("L1", `Hall${suffix}`)],
        asset: [A("A1", `Press${suffix}`), A("A2", `Pump${suffix}`)],
      });
      await pair.load(file(""), "Plant A");
      await pair.load(file(""), "Plant B");
      await pair.edit(pair.find("Plant B", "A1"), "person", "Press by hand");
      await pair.load(file(" II"), "Plant A");
      await pair.load({ asset: [A("A1", "Press III")] }, "Plant B");
      await pair.load(file(" IV"), "Plant B");
    });

    it("two sources in one import are each their own", async () => {
      const pair = new Pair(true);
      const file = (suffix: string, last: string) => ({
        location: [L("L1", `Hall${suffix}`), L(last, "Annex", "L1")],
        asset: [A("A1", `Press${suffix}`), A(last, "Pump", { place: last })],
      });
      const begin = file("", "N1");
      assert.ok(
        await pair.loadBoth({ "Plant A": begin, "Plant B": begin }, false),
      );
      await pair.edit(pair.find("Plant B", "A1"), "person", "Press by hand");
      for (const [turned, last] of [
        [false, "N2"],
        [true, "N3"],
      ] as const)
        assert.ok(
          await pair.loadBoth(
            { "Plant A": file(` ${last}`, last), "Plant B": file(" II", last) },
            turned,
          ),
        );
      await pair.load(file(" IV", "N1"), "Plant A");
      await pair.load(file(" IV", "N3"), "Plant B");
    });

    it("what an undo kept is hidden, and the next import brings it back", async () => {
      const pair = new Pair(false);
      const file = (suffix: string) => ({
        location: [L("L1", "Hall"), L("L2", "Bay", "L1")],
        asset: [
          A("A1", `Press${suffix}`, { place: "L2" }),
          A("A2", `Pump${suffix}`, { place: "L2", under: "A1", note: "S2" }),
          A("A3", "Fan"),
        ],
      });
      const first = await pair.load(file(""));
      assert.ok(first);
      await pair.edit(pair.find("Plant A", "A1"), "person", "Press by hand");
      await pair.retire(pair.find("Plant A", "A2"));
      await pair.undo(first);
      const second = await pair.load(file(" II"));
      const third = await pair.load(file(" III"));
      assert.ok(second && third);
      // Each edit from before the first undo is there again once it is hidden again.
      assert.ok(await pair.undo(third));
      assert.ok(await pair.undo(second));
      await pair.load(file(" IV"));
    });

    it("an edited asset in a place a refresh made stops its undo until it moves out, between two refreshes", async () => {
      const pair = new Pair(false);
      const file = (suffix: string, place: string) => ({
        location: [
          L("L1", "Hall"),
          ...(place === "L1" ? [] : [L(place, "Annex")]),
        ],
        asset: ["A1", "A2", "A3"].map((id) =>
          A(id, `Unit ${id}${suffix}`, { place }),
        ),
      });
      const loads = [
        await pair.load(file("", "L1")),
        await pair.load(file(" II", "L2")),
        await pair.load(file(" III", "L3")),
      ];
      const [first, second, third] = loads;
      assert.ok(first && second && third);
      const [one, two] = ["A1", "A2"].map((id) => pair.find("Plant A", id));
      assert.ok(one && two);
      await pair.edit(one, "agent", "Unit by hand");
      await pair.edit(one, "person", "Unit A1 III");
      assert.equal(await pair.undo(third), false);
      const at = (place: string) => [pair.find("Plant A", place)];
      await pair.edit(one, "person", "Unit A1 III", at("L2"));
      assert.equal(await pair.undo(third), true);
      assert.equal(await pair.undo(second), false);
      await pair.edit(one, "person", "Unit A1 III", at("L1"));
      assert.equal(await pair.undo(second), true);
      assert.equal(await pair.undo(first), true);
    });

    it("two sources refreshed in one import go back together, or neither does", async () => {
      for (const turned of [false, true]) {
        site = await newSite();
        const pair = new Pair(true);
        const file = (suffix: string, place = "L1") => ({
          location: [
            L("L1", `Hall${suffix}`),
            ...(place === "L1" ? [] : [L(place, "Annex")]),
          ],
          asset: ["A1", "A2"].map((id) =>
            A(id, `Unit ${id}${suffix}`, { place }),
          ),
        });
        await pair.load(file(""), "Plant A");
        await pair.load(file(""), "Plant B");
        const joint = await pair.loadBoth(
          { "Plant A": file(" II", "L2"), "Plant B": file(" III", "L2") },
          turned,
        );
        assert.ok(joint);
        const one = pair.find("Plant B", "A1");
        await pair.edit(one, "person", "Unit by hand");
        assert.equal(await pair.undo(joint), false);
        const hall = [pair.find("Plant B", "L1")];
        await pair.edit(one, "person", "Unit A1 III", hall);
        assert.equal(await pair.undo(joint), true);
        assert.ok(
          await pair.loadBoth(
            { "Plant A": file(" II", "L2"), "Plant B": file(" III", "L2") },
            !turned,
          ),
        );
      }
    });

    it("what a refresh brought back is hidden again only when nothing visible is left on it", async () => {
      const pair = new Pair(false);
      const file = {
        location: [L("L1", "Hall")],
        asset: [A("A1", "Press"), A("A2", "Pump", { under: "A1" })],
      };
      const first = await pair.load(file);
      assert.ok(first);
      await pair.retire(pair.find("Plant A", "A2"));
      assert.equal(await pair.undo(first), true);

      // The assets were hidden all along, so they are nothing made since.
      const place = await pair.load({ location: [L("L1", "Hall II")] });
      assert.ok(place);
      assert.equal(await pair.undo(place), true);

      const again = await pair.load(file);
      assert.ok(again);
      await pair.edit(pair.find("Plant A", "A1"), "person", "Press by hand");
      assert.equal(await pair.undo(again), false);
    });

    it("seeded sequences of imports, edits and undos agree at every step", async () => {
      const seeds = Array.from({ length: 24 }, (_, i) => i + 1);
      const seen = new Map<string, number>();
      for (const seed of seeds) {
        site = await newSite();
        const random = randomFrom(seed);
        const pick = <T>(of: readonly T[]): T =>
          of[Math.floor(random() * of.length)] as T;
        const named = seed % 2 === 0;
        const pair = new Pair(named);
        const standing: NonNullable<Awaited<ReturnType<Pair["load"]>>>[] = [];
        const plants = named ? ["Plant A", "Plant B"] : ["Plant A"];
        // Assets stand still and trade parents, or stand alone and move:
        // the model has no rule that a part is where its asset is.
        const tree = seed % 4 < 2;
        const some = <T>(of: readonly T[]) => of.filter(() => random() < 0.75);
        const file = (
          annex = pair.model.all().length > 0 && random() < 0.5,
        ): Set => ({
          location: [
            L("L1", pick(["Hall", "Hall II"])),
            L("L2", "Bay", pick(["L1", undefined])),
            // New in a later import, so what moves there can stop its undo.
            ...(annex ? [L("L3", "Annex")] : []),
          ],
          asset: [
            A("A5", "Belt"),
            ...(tree
              ? some(["T1", "T2"]).map((id) =>
                  A(id, pick(["Press", "Press II"])),
                )
              : []),
            ...some(["A1", "A2", "A3", "A4"]).map((id) =>
              A(id, pick(["Pump", "Pump II"]), {
                note: pick(["", "S1", "S2"]),
                ...(tree
                  ? { under: pick(["T1", "T2", undefined]) }
                  : { place: pick(annex ? ["L2", "L3"] : ["L1", "L2"]) }),
                omit: random() < 0.1,
                error: random() < 0.1,
              }),
            ),
          ],
        });
        try {
          for (let step = 0; step < 9; step++) {
            // Nobody can edit a Retired asset, nor one an undo hid.
            const known = pair.model
              .all()
              .filter(
                (e) =>
                  !e.undone &&
                  !(e.attributes.kind === "asset" && e.attributes.retired),
              );
            const roll = random();
            if (known.length > 0 && roll < 0.35) {
              const entry = pick(known);
              await pair.edit(
                entry.id,
                pick(["person", "agent", "integration", "automation"] as const),
                `By hand ${step}`,
              );
              // Put back, it is still an edit.
              if (random() < 0.5)
                await pair.edit(entry.id, "person", entry.details.title);
              seen.set("edit", (seen.get("edit") ?? 0) + 1);
              continue;
            }
            if (standing.length > 0 && roll < 0.6) {
              // Newest first, as many as go.
              for (let n = pick([1, 2, 3]); n > 0; n--) {
                const newest = standing.at(-1);
                if (!newest) break;
                const again = newest.report.counts.refreshed > 0;
                const what = (await pair.undo(newest)) ? "undo" : "blocked";
                seen.set(what, (seen.get(what) ?? 0) + 1);
                if (what === "blocked") break;
                standing.pop();
                if (again)
                  seen.set(
                    "undo of a refresh",
                    (seen.get("undo of a refresh") ?? 0) + 1,
                  );
              }
              continue;
            }
            const joint = named && random() < 0.4;
            const loaded = joint
              ? await pair.loadBoth(
                  { "Plant A": file(), "Plant B": file() },
                  random() < 0.5,
                )
              : await pair.load(file(), pick(plants));
            if (!loaded) continue;
            standing.push(loaded);
            if (joint) seen.set("joint", (seen.get("joint") ?? 0) + 1);
            for (const o of loaded.report.outcomes)
              seen.set(o.result, (seen.get(o.result) ?? 0) + 1);
            if (random() < (loaded.report.counts.refreshed ? 0.1 : 0.25)) {
              const [first] = loaded.report.outcomes.filter(
                (o) => o.kind === "asset" && o.result === "new",
              );
              const leaf = pair.model
                .all()
                .find(
                  (e) =>
                    pair.ids.get(e.id)?.id === first?.record_id &&
                    !e.sourceId.startsWith("T"),
                );
              if (leaf && random() < 0.5) await pair.retire(leaf.id);
              if (await pair.undo(loaded)) {
                standing.pop();
                seen.set("undo", (seen.get("undo") ?? 0) + 1);
              }
            }
          }
        } catch (err) {
          throw new Error(`seed ${seed}`, { cause: err });
        }
      }
      // Every outcome came up, or the sequences prove less than they say.
      for (const what of [
        "new",
        "refreshed",
        "no_change",
        "skipped",
        "left_out",
        "error",
        "edit",
        "undo",
        "joint",
        "undo of a refresh",
      ])
        assert.ok((seen.get(what) ?? 0) > 3, `${what}: ${seen.get(what)}`);
    });
  });
});
