import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { migrationFiles } from "@hum/db";
import type pg from "pg";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { restoreDatabase } from "./restore-db.ts";
import { exported, server } from "./restore-fixture.ts";
import { comparePlant, readersOf } from "./restore-proof/compare.ts";
import { disconnect, fill, problemsAfter } from "./restore-proof/faults.ts";
import { seedImports } from "./restore-proof/imports.ts";
import {
  allowedLists,
  listProblems,
  statesOf,
  storedStates,
} from "./restore-proof/states.ts";
import { services, startSyncHarness } from "./sync-harness.ts";

// The invented tannery's imports alone, restored and compared (#1507): the
// sources, origins and kinds of 0171, and what an undo hid. What people read of
// a restored import, over two restores, is in restore-imports.test.ts.

const BOOK = "im-dyehouse.xlsx › Mixed";

/** What the whole plant's foundry imports instead, in restore-proof.test.ts. */
const ELSEWHERE = [
  "import_batch.kind=part",
  "import_batch.kind=person",
  "import_batch_row.kind=part",
  "import_batch_row.kind=person",
  "import_batch_kept.reason=invited",
];

/**
 * What only the shed, rope walk and spindle store import. The whole
 * plant is held to these, and restore-proof-import-candidates.test.ts to more.
 */
const CANDIDATES = [
  "import_batch.kind=meter",
  "import_batch.kind=pm",
  "import_batch.kind=work_order",
  "import_batch_row.kind=meter",
  "import_batch_row.kind=pm",
  "import_batch_row.kind=work_order",
  "import_batch_refresh.kind=work_order",
  "import_batch_refresh.kind=part",
  "import_batch_missing.kind=part",
  "import_batch_kept.reason=cancelled",
];

/** What a copy of the restored install is given, and the lines that say so. */
const FAULTS: [name: string, sql: string, problems: string[]][] = [
  [
    "a record that says it came from another row",
    `UPDATE import_batch_row SET origins = jsonb_set(origins, '{1,row}', '9')
     WHERE jsonb_array_length(origins) = 2 RETURNING id`,
    ["import_batch_row id=$id: origins"],
  ],
  [
    "an import that lost one of its sources",
    `UPDATE import_batch SET sources = sources - 0
     WHERE jsonb_array_length(sources) = 4 RETURNING id`,
    ["import_batch id=$id: sources"],
  ],
  [
    "a row that lost its kind",
    `UPDATE import_batch_row SET kind = NULL
     WHERE jsonb_array_length(origins) = 2 RETURNING id`,
    ["import_batch_row id=$id: kind"],
  ],
  [
    "a left-out row that reads as skipped",
    // Hum's own CHECK refuses a skipped row with no record, so the copy loses it first.
    `ALTER TABLE import_batch_row DROP CONSTRAINT import_batch_row_record_check;
     UPDATE import_batch_row SET result = 'skipped'
     WHERE result = 'left_out' AND kind IS NULL RETURNING id`,
    ["import_batch_row id=$id: result"],
  ],
  [
    "a place that an undo hid and the restore shows again",
    "UPDATE location SET undone_at = NULL WHERE name = 'Rinse bay' RETURNING id",
    ["location id=$id: undone_at"],
  ],
];

describe("an invented plant's imports, exported and restored", () => {
  let dir = "";
  let h: Awaited<ReturnType<typeof startSyncHarness>>;
  let target: Awaited<ReturnType<typeof restoreDatabase>>;
  let readers: Awaited<ReturnType<typeof readersOf>>;

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "hum-proof-imports-"));
    [h, target] = await Promise.all([startSyncHarness(), restoreDatabase()]);
    readers = await readersOf(target.app);
    await seedImports(h);
    server.migrations = migrationFiles();
    const check = await exported(h.pool, h.admin, join(dir, "plant.zip"));
    const client = await target.owner.connect();
    const result = await loadRestore({
      client,
      check,
      restoreId: randomUUID(),
      admin: {
        personId: h.admin,
        passwordHash: await hashPassword("Glintmill red pin 2026!"),
      },
    });
    client.release(true);
    await disconnect(target.admin);
    assert.ok(result.ok, JSON.stringify(result));
  });
  after(async () => {
    await target?.close();
    await h?.close();
    await rm(dir, { recursive: true, force: true });
  });

  const matches = async () => {
    try {
      await comparePlant(h.pool, target.app, readers);
    } finally {
      await disconnect(target.app);
    }
  };
  /** What `ask` finds on the plant, then on the restored install. */
  const both = async <T>(ask: (pool: pg.Pool) => Promise<T>) => {
    const found = [await ask(h.appPool), await ask(target.app)] as const;
    await disconnect(target.app);
    return found;
  };

  it("matches record by record", matches);

  for (const [name, sql, expected] of FAULTS)
    it(`finds ${name}`, async () => {
      const { ids, problems } = await problemsAfter(
        target,
        h.pool,
        readers,
        sql,
      );
      assert.deepEqual(problems, fill(expected, ids));
    });

  it("still matches after the faults", matches);

  it("has every value an import may store, and says which one is gone", async () => {
    const lists = (await allowedLists(h.pool)).filter(({ table }) =>
      table.startsWith("import_batch"),
    );
    const wanted = statesOf(lists);
    const elsewhere = [
      ...ELSEWHERE,
      ...CANDIDATES.filter((state) => wanted.includes(state)),
    ];
    for (const held of await both((pool) => storedStates(pool, lists))) {
      assert.deepEqual(listProblems(wanted, held.keys(), elsewhere), []);
      for (const lost of ["left_out", "skipped"]) {
        const state = `import_batch_row.result=${lost}`;
        assert.deepEqual(
          listProblems(
            wanted,
            [...held.keys()].filter((name) => name !== state),
            elsewhere,
          ),
          [`${state}: the plant stores none, and no list says why`],
        );
      }
    }
  });

  it("says which files and rows each record came from", async () => {
    const split = {
      column: 0,
      choices: [
        { value: "Place", kind: "location" },
        { value: "Machine", kind: "asset" },
        { value: "Meter", kind: "left_out" },
      ],
    };
    const source = (
      name: string,
      headers: string[],
      kind: string,
      columns: (string | null)[],
      more = {},
    ) => ({
      name,
      headers,
      header_row: 1,
      mapping: { kind, columns, identify: headers.indexOf("ID") },
      ...more,
    });
    const book = (kind: string, more = {}) =>
      source(BOOK, ["Type", "ID", "Name"], kind, [null, null, "name"], {
        split,
        ...more,
      });
    const yards = [
      source("im-yards.csv", ["ID", "Name"], "location", [null, "name"]),
      source("im-pumps.csv", ["ID", "Name", "Location"], "asset", [
        null,
        "name",
        "location",
      ]),
    ];
    const early = (name: string, headers: string[]) =>
      source(name, headers, "asset", [
        null,
        ...headers.slice(1).map((header) => header.toLowerCase()),
      ]);
    const vats = early("im-assets.csv", ["ID", "Name", "Location"]);
    const sources = [
      { number: 1, sources: null },
      {
        number: 2,
        sources: [early("im-assets.csv", ["ID", "Name", "Location", "Parent"])],
      },
      { number: 3, sources: [vats] },
      { number: 4, sources: [vats] },
      {
        number: 5,
        sources: [
          source("im-halls.csv", ["ID", "Name", "Parent"], "location", [
            null,
            "name",
            "parent",
          ]),
          source(
            "im-drums.csv",
            ["ID", "Name", "Location", "Parent"],
            "asset",
            [null, "name", "location", "parent"],
          ),
          book("location"),
          book("asset", {
            placements: [
              { row: 3, target: { source: BOOK, row: 2 } },
              { row: 4, target: "left_out" },
            ],
          }),
        ],
      },
      { number: 6, sources: yards },
      { number: 7, sources: yards },
    ];
    // Each file goes on from an earlier import's, by that import's number, back
    // to the first of all. One file's places were named by number.
    const link = (
      number: number,
      continues: number,
      continues_file: string,
      first_file: string | null = "im-assets.csv",
      links_by_number: string[] = [],
    ) => ({
      number,
      continues,
      continues_file,
      first: 1,
      first_file,
      first_system: null,
      links_by_number,
    });
    const links = [
      link(2, 1, "im-locations.csv"),
      link(3, 2, "im-assets.csv"),
      link(4, 3, "im-assets.csv"),
      link(5, 1, "im-locations.csv", null),
      link(5, 4, "im-assets.csv"),
      link(5, 4, "im-assets.csv", null),
      link(5, 4, "im-assets.csv"),
      link(6, 5, BOOK, null),
      link(6, 5, "im-drums.csv", "im-assets.csv", ["location"]),
      link(7, 6, "im-yards.csv", null),
      link(7, 6, "im-pumps.csv", "im-assets.csv", ["location"]),
    ];
    const from = (source: string, ...rows: number[]) =>
      rows.map((row) => ({ source, row }));
    const rows = [
      ["location", "Dye hall", [...from(BOOK, 2), ...from("im-halls.csv", 2)]],
      ["location", "Rinse bay", from("im-halls.csv", 3)],
      ["asset", "Soak drum", from("im-drums.csv", 2)],
      ["asset", "Drum motor", from("im-drums.csv", 3)],
      ["asset", "Dye drum", from(BOOK, 3)],
      ["asset", "Spare drum", from(BOOK, 4)],
      // The meter's row has no kind, since Hum brings in no meters.
      [null, "Meter", from(BOOK, 5)],
    ].map(([kind, name, origins], position) => ({
      kind,
      name,
      origins,
      left_out: position > 4 && { code: "left_out" },
    }));
    for (const found of await both(async (pool) => [
      (
        await pool.query(
          `SELECT number, (SELECT jsonb_agg(source - $1::text[] ORDER BY nth)
             FROM jsonb_array_elements(sources) WITH ORDINALITY AS s (source, nth)) AS sources
           FROM import_batch ORDER BY number`,
          [
            [
              "continues",
              "continues_file",
              "first_import",
              "first_file",
              "first_system",
              "links_by_number",
            ],
          ],
        )
      ).rows,
      (
        await pool.query(
          `SELECT b.number, before.number AS continues, source -> 'continues_file' AS continues_file,
             first.number AS first, source -> 'first_file' AS first_file,
             source -> 'first_system' AS first_system, source -> 'links_by_number' AS links_by_number
           FROM import_batch b CROSS JOIN LATERAL
             jsonb_array_elements(b.sources) WITH ORDINALITY AS s (source, nth)
           LEFT JOIN import_batch before ON before.id = (source ->> 'continues')::uuid
           LEFT JOIN import_batch first ON first.id = (source ->> 'first_import')::uuid
           ORDER BY b.number, nth`,
        )
      ).rows,
      (
        await pool.query(
          `SELECT r.kind, r.name, r.origins,
             CASE WHEN r.result = 'left_out' AND r.record_id IS NULL THEN r.reason
                  ELSE to_jsonb(r.result = 'left_out' OR r.record_id IS NULL) END AS left_out
           FROM import_batch_row r JOIN import_batch b ON b.id = r.batch_id
           WHERE b.number = 5 ORDER BY r.position`,
        )
      ).rows,
      (
        await pool.query(
          `SELECT count(*)::int AS rows, count(r.kind)::int AS kinds, count(r.origins)::int AS origins
           FROM import_batch_row r JOIN import_batch b ON b.id = r.batch_id
           WHERE b.sources IS NULL`,
        )
      ).rows,
    ]))
      assert.deepEqual(found, [
        sources,
        links,
        rows,
        [{ rows: 2, kinds: 0, origins: 0 }],
      ]);
  });

  it("offers no Undo of any of them", async () => {
    const { rows } = await h.pool.query<{ id: string; site_id: string }>(
      "SELECT id, site_id FROM import_batch ORDER BY number",
    );
    const [before, restored] = await both(async (pool) => {
      const { imports } = services(pool);
      const plans = [];
      for (const { id, site_id } of rows)
        plans.push(await imports.undoPlan(site_id, id));
      return plans;
    });
    const states = before.map((plan) => plan?.state);
    assert.equal(states.at(-1), "ready");
    assert.deepEqual(
      restored.map((plan) => [
        plan?.state,
        plan?.state === "unavailable" && plan.before_restore,
      ]),
      states.map((state) =>
        state === "undone" ? [state, false] : ["unavailable", true],
      ),
    );
  });
});
