import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { createRecord, migrate, updateRecord, withActor } from "@hum/db";
import type { PartReservationCommand, PartShortageFill } from "@hum/session";
import type pg from "pg";
import {
  applyPartReservationCommand,
  applyPartShortageFill,
  resolvePartChange,
} from "../src/part-reservation-store.ts";
import { hashPassword } from "../src/passwords.ts";
import { loadRestore } from "../src/restore-load.ts";
import { checkRestore } from "../src/restore-reader.ts";
import { restoreDatabase } from "./restore-db.ts";
import { fixture, limits, server } from "./restore-fixture.ts";

const state = async (pool: pg.Pool) => ({
  fills: (
    await pool.query(
      "SELECT to_jsonb(f) - 'sync_seq' - 'sync_txid' AS f FROM work_order_part_fill f ORDER BY id",
    )
  ).rows,
  holds: (
    await pool.query(
      `SELECT id, requested::float8, reserved::float8, shortage::float8
       FROM work_order_part_reservation ORDER BY id`,
    )
  ).rows,
  shelves: (
    await pool.query(
      "SELECT id, on_hand::float8, reserved::float8 FROM part_bin ORDER BY id",
    )
  ).rows,
  audit: (
    await pool.query(
      `SELECT action, record_id, after_value->>'quantity' AS quantity
       FROM audit_entry WHERE table_name = 'work_order_part_fill' ORDER BY id`,
    )
  ).rows,
});

it("restores a filled shortage as it stood, and still knows its retry (#1704)", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "hum-part-fill-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "export.zip");
  /** Changes still on their way at the export, which Hum had said weren't saved. */
  const late: {
    planner: string;
    order: string;
    change: PartShortageFill | PartReservationCommand;
  }[] = [];
  const made: { planner: string; pump: string; fill: object }[] = [];
  let before: Awaited<ReturnType<typeof state>> | undefined;
  const admin = await fixture(path, async (pool, admin, site, _local, h) => {
    const planner = await h.person("Example Planner");
    const setup = await withActor(pool, admin, async (tx) => {
      await createRecord(tx, "site_member", {
        site_id: site,
        person_id: planner,
        roles: ["Planner"],
      });
      const place = await createRecord(tx, "location", {
        site_id: site,
        name: "Example pump room",
      });
      const store = await createRecord(tx, "storeroom", {
        site_id: site,
        name: "Example store",
      });
      const bin = await createRecord(tx, "storeroom_bin", {
        site_id: site,
        storeroom_id: store.id,
        name: "A01",
      });
      const { rows } = await tx.client.query(
        "SELECT organisation_id FROM site WHERE id = $1",
        [site],
      );
      return { place, store, bin, organisation_id: rows[0].organisation_id };
    });
    // The second pair's pump job is cancelled later, so its receipt names a
    // job that could no longer be given one.
    for (const end of ["kept", "cancelled", "late"]) {
      const { shelf, jobs } = await withActor(pool, admin, async (tx) => {
        const part = await createRecord(tx, "part", {
          site_id: site,
          organisation_id: setup.organisation_id,
          name: `Example seal ${end}`,
          stock_unit: "each",
        });
        const shelf = await createRecord(tx, "part_bin", {
          site_id: site,
          storeroom_id: setup.store.id,
          bin_id: setup.bin.id,
          part_id: part.id,
          on_hand: 1,
        });
        const jobs: string[] = [];
        for (const title of ["Example standby service", "Example pump repair"])
          jobs.push(
            (
              await createRecord(tx, "work_order", {
                site_id: site,
                location_id: setup.place.id,
                title,
                work_type: "corrective",
                urgency: "normal",
                priority: 3,
                target_from: new Date(),
                finish_by: new Date(),
              })
            ).id,
          );
        return { shelf: shelf.id, jobs };
      });
      const [standby, pump] = jobs as [string, string];
      const source_id = randomUUID();
      const demand_id = randomUUID();
      for (const [order, reservation_id] of [
        [standby, source_id],
        [pump, demand_id],
      ] as const) {
        const held = await withActor(pool, planner, (tx) =>
          applyPartReservationCommand(tx, planner, order, {
            kind: "reserve_part",
            reservation_id,
            part_bin_id: shelf,
            quantity: 1,
          }),
        );
        assert.ok(!("error" in held), JSON.stringify(held));
      }
      const fill = { fill_id: randomUUID(), source_id, demand_id, quantity: 1 };
      const seen = await withActor(pool, planner, (tx) =>
        applyPartShortageFill(tx, planner, pump, fill, true),
      );
      assert.ok(!("error" in seen), JSON.stringify(seen));
      if (end === "late") {
        const move = {
          kind: "move_part_reservation",
          reservation_id: randomUUID(),
          source_id,
          destination_work_order_id: pump,
          quantity: 1,
        } as const;
        const moved = await withActor(pool, planner, (tx) =>
          applyPartReservationCommand(tx, planner, standby, move, {
            preview: true,
          }),
        );
        assert.ok("review_token" in moved, JSON.stringify(moved));
        for (const [order, change, { review_token }] of [
          [pump, fill, seen],
          [standby, move, moved],
        ] as const) {
          assert.ok(review_token);
          late.push({ planner, order, change: { ...change, review_token } });
          assert.deepEqual(
            await withActor(pool, planner, (tx) =>
              resolvePartChange(tx, planner, order, change),
            ),
            { outcome: "not_saved" },
          );
        }
        // One more on its way, which nobody asked after.
        const other = { ...fill, fill_id: randomUUID() };
        const { review_token } = (await withActor(pool, planner, (tx) =>
          applyPartShortageFill(tx, planner, pump, other, true),
        )) as { review_token: string };
        late.push({ planner, order: pump, change: { ...other, review_token } });
        continue;
      }
      const done = await withActor(pool, planner, (tx) =>
        applyPartShortageFill(tx, planner, pump, {
          ...fill,
          review_token: seen.review_token,
        }),
      );
      assert.ok(!("error" in done), JSON.stringify(done));
      if (end === "cancelled")
        await withActor(pool, admin, async (tx) => {
          await tx.client.query(
            "SELECT set_config('hum.reason', 'Example pump retired', true)",
          );
          await updateRecord(tx, "work_order", pump, { status: "cancelled" });
        });
      made.push({ planner, pump, fill });
    }
    before = await state(pool);
  });
  assert.equal(before?.fills.length, 2);
  assert.equal(before?.audit.length, 2);

  const check = await checkRestore(path, server, limits);
  assert.ok(check.ok, JSON.stringify(check));
  const h = await restoreDatabase();
  t.after(() => h.close());
  const client = await h.owner.connect();
  try {
    const result = await loadRestore({
      client,
      check,
      restoreId: randomUUID(),
      admin: {
        personId: admin,
        passwordHash: await hashPassword("New test phrase 987!"),
      },
    });
    assert.ok(result.ok, JSON.stringify(result));
  } finally {
    client.release();
  }
  assert.deepEqual(await migrate(h.owner), []);
  assert.deepEqual(await state(h.app), before);

  const [kept] = made;
  assert.ok(kept);
  const again = await withActor(h.app, kept.planner, (tx) =>
    applyPartShortageFill(tx, kept.planner, kept.pump, kept.fill as never),
  );
  assert.ok(!("error" in again), JSON.stringify(again));
  assert.deepEqual(await state(h.app), before);
  // Each still arrives with a review that holds, on the restored copy.
  const arrives = ({ planner, order, change }: (typeof late)[number]) =>
    withActor(
      h.app,
      planner,
      (tx): Promise<object> =>
        "fill_id" in change
          ? applyPartShortageFill(tx, planner, order, change)
          : applyPartReservationCommand(tx, planner, order, change),
    );
  const unasked = late.pop();
  assert.ok(unasked && late.length === 2);
  for (const one of late)
    assert.deepEqual(await arrives(one), {
      error: "part_reservation_review_required",
    });
  assert.deepEqual(await state(h.app), before);
  // Its id alone stops each: the reviews still hold here, as this one's does.
  const saved = await arrives(unasked);
  assert.ok(!("error" in saved), JSON.stringify(saved));
});
