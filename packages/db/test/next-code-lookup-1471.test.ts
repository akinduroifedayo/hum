import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type pg from "pg";
import { migrate, migrationsDir } from "../src/migrate.ts";
import {
  type ActorTx,
  createRecord,
  type RecordFields,
  removeRecord,
  updateRecord,
  withActor,
} from "../src/records.ts";
import { freshDatabase } from "../src/testing.ts";

// #1471: the next asset or location code is read from the end of an index. It
// comes out as it did when every record at the site was read.

type Coded = RecordFields & { code: string };
type Kind = "asset" | "location";

const LOOKUP_MIGRATION = "0176_next_code_lookup.sql";
const ACTOR = "person:test-planner";
const KINDS = [
  { kind: "location", prefix: "LOC" },
  { kind: "asset", prefix: "AST" },
] as const;

const act = <T>(pool: pg.Pool, work: (tx: ActorTx) => Promise<T>) =>
  withActor(pool, ACTOR, work);

/** A site and the location its assets go in. */
async function addSite(pool: pg.Pool) {
  return act(pool, async (tx) => {
    const organisation = await createRecord(tx, "organisation", {
      name: "Example Code Works",
    });
    const site = await createRecord(tx, "site", {
      organisation_id: organisation.id,
      name: "Example Plant",
      code: "TEST",
      time_zone: "UTC",
      currency: "USD",
    });
    const place = await createRecord(tx, "location", {
      site_id: site.id,
      name: "Test Hall",
    });
    return { id: site.id, place: place.id };
  });
}
type Site = Awaited<ReturnType<typeof addSite>>;

const add = (tx: ActorTx, kind: Kind, site: Site) =>
  createRecord<Coded>(tx, kind, {
    site_id: site.id,
    name: "Test Record",
    ...(kind === "asset" ? { location_id: site.place } : {}),
  });

describe("the next code at a site", () => {
  let db: Awaited<ReturnType<typeof freshDatabase>>;
  before(async () => {
    db = await freshDatabase();
  });
  after(() => db?.close());

  for (const { kind, prefix } of KINDS) {
    const make = (site: Site) => act(db.appPool, (tx) => add(tx, kind, site));
    const edit = (id: string, code: string) =>
      act(db.appPool, (tx) => updateRecord(tx, kind, id, { code }));

    it(`counts only ${prefix} numbers, padded, edited or removed`, async () => {
      const site = await addSite(db.appPool);
      const first = await make(site);
      await edit(first.id, `${prefix}-000087`);
      const second = await make(site);
      assert.equal(second.code, `${prefix}-0088`);

      // Neither reads as a number, so neither moves the next code.
      await edit(second.id, `${prefix}-99X`);
      const third = await make(site);
      assert.equal(third.code, `${prefix}-0088`);
      await edit(third.id, "NULL");
      const fourth = await make(site);
      assert.equal(fourth.code, `${prefix}-0088`);

      // As text, 10032 sorts before 9999.
      await edit(fourth.id, `${prefix}-9999`);
      const fifth = await make(site);
      assert.equal(fifth.code, `${prefix}-10000`);
      await edit(fifth.id, `${prefix}-10032`);
      await act(db.appPool, (tx) => removeRecord(tx, kind, fifth.id));
      assert.equal((await make(site)).code, `${prefix}-10033`);
    });

    it(`gives each ${kind} made at the same moment its own code, and a rolled-back one is used again`, async () => {
      const site = await addSite(db.appPool);
      const start = await make(site);
      const from = Number(start.code.slice(4));
      let arrived = 0;
      let open = () => {};
      const together = new Promise<void>((resolve) => {
        open = resolve;
      });
      const made = await Promise.all(
        Array.from({ length: 8 }, () =>
          act(db.appPool, async (tx) => {
            if (++arrived === 8) open();
            await together;
            return (await add(tx, kind, site)).code;
          }),
        ),
      );
      const numbers = made.map((code) => Number(code.slice(4)));
      assert.deepEqual(
        numbers.sort((a, b) => a - b),
        Array.from({ length: 8 }, (_, i) => from + 1 + i),
      );

      const undone = randomUUID();
      let lost = "";
      await assert.rejects(
        act(db.appPool, async (tx) => {
          lost = (await add(tx, kind, site)).code;
          throw new Error(undone);
        }),
        new RegExp(undone),
      );
      assert.equal((await make(site)).code, lost);
    });
  }
});

/**
 * How many rows and index entries of `kind` adding `count` records reads, all
 * in one transaction as an import adds them.
 */
async function readsToAdd(
  pool: pg.Pool,
  kind: Kind,
  site: Site,
  count: number,
): Promise<number> {
  return act(pool, async (tx) => {
    const read = async () => {
      const { rows } = await tx.client.query<{ entries: string }>(
        `SELECT sum(pg_stat_get_xact_tuples_returned(o.oid)) AS entries
         FROM (SELECT $1::regclass::oid AS oid
               UNION ALL
               SELECT indexrelid FROM pg_index
               WHERE indrelid = $1::regclass) o`,
        [kind],
      );
      return Number(rows[0]?.entries);
    };
    const start = await read();
    await tx.client.query(
      kind === "asset"
        ? `INSERT INTO asset (site_id, name, location_id)
           SELECT $1, 'Test Record ' || n, $2 FROM generate_series(1, $3::int) n`
        : `INSERT INTO location (site_id, name, parent_id)
           SELECT $1, 'Test Record ' || n, $2 FROM generate_series(1, $3::int) n`,
      [site.id, site.place, count],
    );
    return (await read()) - start;
  });
}

// An import adds up to 2,000 records in one transaction. Reading the whole
// site for each code made that the slowest part of it. PostgreSQL goes back to
// doing so if a later migration drops either index, the ORDER BY ... LIMIT 1
// lookup, or the functions' plan_cache_mode, each in one of these two states.
describe("adding many records doesn't read the whole site for each code", () => {
  const COUNT = 400;
  // Reading every earlier record comes to about COUNT / 2 for each one added.
  const MOST = COUNT * 20;

  for (const { kind } of KINDS) {
    it(`${kind}s, when the table was nearly empty at its last VACUUM`, async () => {
      const db = await freshDatabase();
      try {
        const site = await addSite(db.appPool);
        await act(db.appPool, async (tx) => {
          for (let i = 0; i < 5; i++) await add(tx, kind, site);
        });
        await db.pool.query(`VACUUM (ANALYZE) ${kind}`);
        const reads = await readsToAdd(db.appPool, kind, site, COUNT);
        assert.ok(reads < MOST, `${COUNT} new ${kind}s read ${reads} rows`);
      } finally {
        await db.close();
      }
    });

    it(`${kind}s, at a new site beside a full one`, async () => {
      const db = await freshDatabase();
      try {
        await readsToAdd(db.appPool, kind, await addSite(db.appPool), 2000);
        await db.pool.query(`ANALYZE ${kind}`);
        const site = await addSite(db.appPool);
        const reads = await readsToAdd(db.appPool, kind, site, COUNT);
        assert.ok(reads < MOST, `${COUNT} new ${kind}s read ${reads} rows`);
      } finally {
        await db.close();
      }
    });
  }
});

describe("a database from before the lookup changed", () => {
  it("keeps every record and carries on from its codes", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-migrations-"));
    for (const file of fs.readdirSync(migrationsDir))
      if (file.endsWith(".sql") && file < LOOKUP_MIGRATION)
        fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
    const db = await freshDatabase(dir);
    try {
      const site = await addSite(db.appPool);
      for (const { kind, prefix } of KINDS)
        await act(db.appPool, async (tx) => {
          const edited = await add(tx, kind, site);
          await updateRecord(tx, kind, edited.id, { code: `${prefix}-0500` });
          const removed = await add(tx, kind, site);
          await removeRecord(tx, kind, removed.id);
          const custom = await add(tx, kind, site);
          await updateRecord(tx, kind, custom.id, {
            code: `${kind}-A`.toUpperCase(),
          });
        });
      const saved = async () =>
        (
          await db.pool.query(
            `SELECT to_jsonb(a) AS record FROM asset a
             UNION ALL SELECT to_jsonb(l) FROM location l
             ORDER BY 1`,
          )
        ).rows;
      const before = await saved();

      const applied = await migrate(db.pool);
      assert.equal(applied[0], LOOKUP_MIGRATION);
      assert.deepEqual(await migrate(db.pool), []);
      assert.deepEqual(await saved(), before);

      for (const { kind, prefix } of KINDS) {
        const next = await act(db.appPool, (tx) => add(tx, kind, site));
        assert.equal(next.code, `${prefix}-0502`);
      }
    } finally {
      await db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
