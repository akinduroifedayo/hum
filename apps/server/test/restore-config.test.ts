import assert from "node:assert/strict";
import { stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { describe, it } from "node:test";
import type pg from "pg";
import {
  databaseDisk,
  RestoreConfigError,
  restoreDiskSettings,
} from "../src/restore-config.ts";
import type { RestoreSetup } from "../src/restore-setup.ts";
import { whileAvailable } from "../src/restore-startup.ts";

const MB = 1e6;
const GB = 1e9;

describe("what the server knows of the database's disk", () => {
  it("reads two settings, and refuses one that isn't", async () => {
    assert.deepEqual(await restoreDiskSettings({}), {});
    assert.deepEqual(
      await restoreDiskSettings({
        HUM_RESTORE_DISK: ` ${tmpdir()} `,
        HUM_RESTORE_DATABASE_LIMIT: "80 GB",
      }),
      { folder: tmpdir(), limit: 80 * GB },
    );
    for (const limit of ["80", "0GB", "-1GB", "1.5TB", "80gb", "80GiB"])
      await assert.rejects(
        restoreDiskSettings({ HUM_RESTORE_DATABASE_LIMIT: limit }),
        RestoreConfigError,
      );
    for (const folder of ["tmp", "/no/such/folder", process.execPath])
      await assert.rejects(
        restoreDiskSettings({ HUM_RESTORE_DISK: folder }),
        RestoreConfigError,
      );
  });

  it("counts a folder only on the recorded device, and the smaller of the two", async () => {
    const facts = {
      most: 1024 ** 3,
      kept: 0,
      slot_most: null as number | null,
      slots: false,
      archives: false,
      device: null as string | null,
      size: 30 * MB,
    };
    const db = {
      query: async (sql: string) => ({
        rows: [/pg_ls_waldir/.test(sql) ? { size: 0 } : facts],
      }),
    } as unknown as pg.Pool;
    const folder = tmpdir();
    const look = async (settings: object) =>
      (await databaseDisk(db, settings))?.look();

    assert.equal(await look({}), undefined);
    assert.equal(await look({ folder }), undefined);
    assert.equal((await look({ folder, limit: GB }))?.free, 970 * MB);
    facts.device = "12345";
    assert.equal(await look({ folder }), undefined);
    facts.device = String((await stat(folder)).dev);
    assert.ok(((await look({ folder }))?.free ?? 0) > 0);
    assert.equal((await look({ folder, limit: 40 * MB }))?.free, 10 * MB);
    assert.equal((await look({ folder, limit: 20 * MB }))?.free, 0);
    // A slot without a limit can keep the whole log, as archiving can.
    assert.equal((await look({ folder }))?.log.keepsAll, false);
    facts.slots = true;
    assert.equal((await look({ folder }))?.log.keepsAll, true);
    facts.slot_most = 5 * GB;
    assert.deepEqual((await look({ folder }))?.log, {
      most: 1024 ** 3,
      kept: 5 * GB,
      keepsAll: false,
    });
  });
});

it("takes a new upload only while someone could restore it, and leaves the others alone", async () => {
  const held = { size: 9, received: 3, partBytes: 1, state: "accepting" };
  const known = { ok: true, upload: held };
  const unknown = { ok: false, refusal: { error: "unknown" } };
  let there = false;
  const setup = whileAvailable(
    {
      prepare: async (token: string | null) => ({
        ok: true,
        token: token ?? "fresh",
      }),
      upload: async (token: string | null) => (token ? known : unknown),
      start: async () => known,
    } as unknown as RestoreSetup,
    async () => there,
  );
  const unavailable = { ok: false, refusal: { error: "unavailable" } };
  assert.deepEqual(await setup.prepare(null), unavailable);
  assert.deepEqual(await setup.start(null, 9), unavailable);
  assert.deepEqual(await setup.prepare("mine"), { ok: true, token: "mine" });
  assert.deepEqual(await setup.start("mine", 9), known);
  there = true;
  assert.deepEqual(await setup.prepare(null), { ok: true, token: "fresh" });
  assert.deepEqual(await setup.start(null, 9), known);
});
