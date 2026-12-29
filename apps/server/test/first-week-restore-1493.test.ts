import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { before, describe, it, type TestContext } from "node:test";
import { createRecord, migrate, withActor } from "@hum/db";
import { firstWeekProgress } from "@hum/session";
import type pg from "pg";
import { createFirstWeekService } from "../src/first-week.ts";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { copyDatabase, restoreDatabase } from "./restore-db.ts";
import {
  before0181,
  editArchive,
  fixture,
  limits,
  readArchive,
  server,
} from "./restore-fixture.ts";

// The list comes back as it stood in the export (#1493, AI rule 15; Import,
// export and restore rule 31). Invented data only.

type List = NonNullable<
  Awaited<ReturnType<ReturnType<typeof createFirstWeekService>["read"]>>
>;
const passwordHash = await hashPassword("New test phrase 987!");

async function listOf(pool: pg.Pool, person: string): Promise<List> {
  const list = await createFirstWeekService({ pool }).read(person);
  assert.ok(list);
  return list;
}
const stored = async (pool: pg.Pool) =>
  (await pool.query("SELECT to_jsonb(l) AS list FROM first_week_list l")).rows;
const withoutInstall = ({ install: _, ...list }: List) => list;

describe("the first week list in a restored export (#1493)", () => {
  let dir: string;
  let path: string;
  let admin: string;
  let source: { list: List; stored: unknown[] };

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "hum-first-week-"));
    path = join(dir, "export.zip");
    admin = await fixture(path, async (pool, admin) => {
      const { id: site } = (
        await pool.query("SELECT site_id AS id FROM first_week_list")
      ).rows[0];
      await withActor(pool, admin, async (tx) => {
        const place = await createRecord(tx, "location", {
          site_id: site,
          name: "Boiler room",
        });
        await createRecord(tx, "asset", {
          site_id: site,
          location_id: place.id,
          name: "Feed pump",
        });
      });
      const service = createFirstWeekService({ pool });
      const { install } = await listOf(pool, admin);
      await service.skip(admin, install, "labels");
      await service.hide(admin, install);
      source = {
        list: await listOf(pool, admin),
        stored: await stored(pool),
      };
    });
  });

  async function restored(t: TestContext, archive: string) {
    const check = await checkRestore(archive, server, limits);
    assert.ok(check.ok, JSON.stringify(check));
    const h = await restoreDatabase();
    t.after(() => h.close());
    const client = await h.owner.connect();
    try {
      const result = await loadRestore({
        client,
        check,
        restoreId: randomUUID(),
        admin: { personId: admin, passwordHash },
      });
      assert.ok(result.ok, JSON.stringify(result));
    } finally {
      client.release();
    }
    assert.deepEqual(await migrate(h.owner), []);
    return h;
  }

  it("is part done, skipped and hidden as it was, under the new install's mark, and tells nobody", async (t) => {
    const h = await restored(t, path);
    const waiting = async () =>
      (
        await h.app.query(
          `SELECT (SELECT count(*)::int FROM hum_event WHERE dispatched_at IS NULL) AS events,
             (SELECT count(*)::int FROM notification) AS notifications,
             (SELECT count(*)::int FROM mail_queue) AS mail`,
        )
      ).rows[0];
    const quiet = await waiting();
    assert.equal(quiet.events, 0);
    assert.deepEqual(await stored(h.app), source.stored);

    const list = await listOf(h.app, admin);
    assert.deepEqual(withoutInstall(list), withoutInstall(source.list));
    assert.equal(list.hidden, true);
    const progress = firstWeekProgress(list.steps);
    assert.deepEqual([progress.done, progress.skipped], [1, 1]);
    assert.deepEqual(await stored(h.app), source.stored, "reading keeps it");

    // A choice made on the old Hum is refused; one made on this Hum is kept.
    const service = createFirstWeekService({ pool: h.app });
    assert.notEqual(list.install, source.list.install);
    assert.deepEqual(await service.show(admin, source.list.install), {
      error: "install_changed",
    });
    assert.equal((await listOf(h.app, admin)).hidden, true);
    assert.deepEqual(await service.show(admin, list.install), { saved: true });
    assert.equal((await listOf(h.app, admin)).hidden, false);
    assert.deepEqual(await waiting(), quiet);

    // The same rows also go through pg_dump and pg_restore.
    const copy = await copyDatabase(t, h, join(dir, "copy.dump"));
    assert.deepEqual(
      withoutInstall(await listOf(copy, admin)),
      withoutInstall(await listOf(h.app, admin)),
    );
  });

  it("stays absent for a company whose export is from before the list", async (t) => {
    const original = await readArchive(path);
    const older = await editArchive(original, dir, (m, files) => {
      before0181(m, files);
      m.hum.migrations = m.hum.migrations.filter(
        (name) => name !== "0181_first_week.sql",
      );
    });
    const h = await restored(t, older);
    assert.deepEqual(await stored(h.app), []);
    assert.equal(
      await createFirstWeekService({ pool: h.app }).read(admin),
      null,
    );
  });
});
