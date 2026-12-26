import { randomBytes, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { Writable } from "node:stream";
import { createRecord, withActor } from "@hum/db";
import { writePackage } from "../src/full-export-build.ts";
import { sha256 } from "./full-export-package.ts";
import { startSyncHarness } from "./sync-harness.ts";
export async function generate(
  path: string,
  count: number,
  watch?: (pool: import("pg").Pool) => () => Promise<void>,
) {
  const h = await startSyncHarness();
  const stop = watch?.(h.pool);
  try {
    const site_id = (await h.createSite("Copper Mill", [])).id;
    await withActor(h.pool, h.admin, async (tx) => {
      const location = await createRecord(tx, "location", {
        site_id,
        name: "Pump house",
        code: "PUMP",
      });
      const order = await createRecord(tx, "work_order", {
        site_id,
        location_id: location.id,
        title: "Test valves",
        work_type: "inspection",
        urgency: "normal",
        priority: 3,
        target_from: new Date(),
        finish_by: new Date(),
      });
      await tx.client.query(
        `INSERT INTO hum_event(organisation_id,site_id,kind,record_table,record_id,actor,source,payload,dispatched_at)
        SELECT organisation_id,id,'work_order_changed','work_order',$1,$2,'person',
          jsonb_build_object('note',repeat('a',$3)),now() FROM site WHERE id=$4`,
        [order.id, h.admin, 2 * 1024 ** 2 - 2048, site_id],
      );
      const data = randomBytes(4 * 1024 * 1024);
      const hash = sha256(data);
      await tx.client.query(
        `INSERT INTO media(id,site_id,work_order_id,kind,mime_type,byte_size,part_size,part_count,digest)
 SELECT gen_random_uuid(),$1,$2,'photo','image/jpeg',$3::integer,$3::integer,1,$4 FROM generate_series(1,$5)`,
        [
          site_id,
          order.id,
          data.length,
          sha256(Buffer.from(hash, "hex")),
          count,
        ],
      );
      await tx.client.query(
        `INSERT INTO media_part(site_id,media_id,part_index,byte_size,sha256,data)
 SELECT site_id,id,0,byte_size,$1,$2 FROM media`,
        [hash, data],
      );
      await tx.client.query("UPDATE media SET verified_at=now()");
    });
    const db = await h.pool.connect();
    try {
      await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await writePackage(
        {
          db,
          madeBy: h.admin,
          humVersion: "1.9",
          snapshotAt: new Date(),
          async progress() {},
        },
        Writable.toWeb(createWriteStream(path, { mode: 0o600 })),
      );
    } finally {
      db.release(true);
    }
    return h.admin;
  } finally {
    await stop?.();
    await h.close();
  }
}
