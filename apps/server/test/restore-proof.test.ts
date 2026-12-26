import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { migrationFiles } from "@hum/db";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { restoreDatabase } from "./restore-db.ts";
import { exported, server } from "./restore-fixture.ts";
import { comparePlant } from "./restore-proof/compare.ts";
import { disconnect, fill, problemsAfter } from "./restore-proof/faults.ts";
import { seedPlant } from "./restore-proof/plant.ts";
import { startSyncHarness } from "./sync-harness.ts";

/** Flips one bit of a file part, and its checksum with it. */
const flip = (from: string) => `
  UPDATE ${from}_part SET data = set_byte(data, 0, get_byte(data, 0) # 1),
    sha256 = encode(sha256(set_byte(data, 0, get_byte(data, 0) # 1)), 'hex')`;

// `$id` is the record a fault changed; every line the comparison may say is listed.
const FAULTS: [name: string, sql: string, problems: string[]][] = [
  [
    "a changed value",
    "UPDATE asset SET name = name || ' 2' WHERE id = (SELECT id FROM asset ORDER BY id LIMIT 1) RETURNING id",
    ["asset id=$id: name"],
  ],
  [
    "a link to another record",
    `UPDATE work_order SET asset_id = other.id FROM (
       SELECT w.id AS order_id, a.id FROM work_order w JOIN asset a
         ON a.site_id = w.site_id AND a.id <> w.asset_id ORDER BY w.id, a.id LIMIT 1) other
     WHERE work_order.id = other.order_id RETURNING work_order.id`,
    ["work_order id=$id: asset_id"],
  ],
  [
    "one byte of a photo or recording",
    `${flip("media")} WHERE id = (SELECT p.id FROM media_part p JOIN media m ON m.id = p.media_id
       WHERE p.data IS NOT NULL AND m.verified_at IS NOT NULL ORDER BY p.id LIMIT 1)
     RETURNING id, media_id AS owner`,
    [
      "media id=$owner: its file does not match its checksum",
      "media_part id=$id: data, sha256",
    ],
  ],
  [
    "one byte of a document",
    `${flip("document")} WHERE id = (SELECT p.id FROM document_part p JOIN document_version v ON v.id = p.version_id
       WHERE v.verified_at IS NOT NULL
         AND NOT EXISTS (SELECT FROM document_version c WHERE c.copied_from_id = v.id) ORDER BY p.id LIMIT 1)
     RETURNING id, version_id AS owner`,
    [
      "document_version id=$owner: its file does not match its checksum",
      "document_part id=$id: data, sha256",
    ],
  ],
  [
    "a copied document that follows another original",
    `UPDATE document_version c SET copied_from_id = (SELECT s.id FROM document_version s
       WHERE s.verified_at IS NOT NULL AND s.copied_from_id IS NULL AND s.digest <> c.digest
       ORDER BY s.id LIMIT 1)
     WHERE c.id = (SELECT id FROM document_version WHERE copied_from_id IS NOT NULL ORDER BY id LIMIT 1)
     RETURNING id`,
    [
      "document_version id=$id: its file does not match its checksum",
      "document_version id=$id: copied_from_id",
    ],
  ],
  [
    "a missing record",
    "DELETE FROM work_order_time WHERE id = (SELECT id FROM work_order_time ORDER BY id LIMIT 1) RETURNING id",
    ["work_order_time id=$id: missing after the restore"],
  ],
  [
    "an extra record",
    "INSERT INTO person (organisation_id, name) SELECT id, 'Extra' FROM organisation RETURNING id",
    ["person id=$id: not in the original"],
  ],
  [
    "a changed audit entry",
    `UPDATE audit_entry SET after_value = after_value || '{"name": "Other"}'
     WHERE id = (SELECT min(id) FROM audit_entry WHERE after_value ? 'name') RETURNING id`,
    ["audit_entry id=$id: after_value"],
  ],
  [
    "a site on Hum's AI switched off for a key it didn't use",
    `UPDATE site_ai_setting SET mode = 'off' WHERE mode = 'on'
     AND site_id = (SELECT id FROM site WHERE code = 'AX3') RETURNING id`,
    ["site_ai_setting id=$id: mode"],
  ],
  [
    "a site that forgot it used its own key",
    `UPDATE site_ai_setting SET resume_mode = NULL
     WHERE site_id = (SELECT id FROM site WHERE code = 'AX1') RETURNING id`,
    ["site_ai_setting id=$id: resume_mode"],
  ],
  [
    "a site that took its own agent for its own key",
    `UPDATE site_ai_setting SET resume_mode = 'own_key'
     WHERE site_id = (SELECT id FROM site WHERE code = 'AX5') RETURNING id`,
    ["site_ai_setting id=$id: resume_mode"],
  ],
  [
    "a site switched off its on-site model",
    `UPDATE site_ai_setting SET mode = 'off'
     WHERE site_id = (SELECT id FROM site WHERE code = 'AX6') RETURNING id`,
    ["site_ai_setting id=$id: mode"],
  ],
];

describe("an invented plant, exported and restored", () => {
  let dir = "";
  let h: Awaited<ReturnType<typeof startSyncHarness>>;
  let target: Awaited<ReturnType<typeof restoreDatabase>>;

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "hum-proof-"));
    [h, target] = await Promise.all([startSyncHarness(), restoreDatabase()]);
    await seedPlant(h);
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
    await comparePlant(h.pool, target.app);
    await disconnect(target.app);
  };

  it("matches record by record and byte by byte", matches);

  for (const [name, sql, expected] of FAULTS)
    it(`finds ${name}`, async () => {
      const { ids, problems } = await problemsAfter(target, h.pool, sql);
      assert.deepEqual(problems, fill(expected, ids));
    });

  it("still matches after the faults", matches);
});
