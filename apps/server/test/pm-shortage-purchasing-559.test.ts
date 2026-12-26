import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  createRecord,
  migrate,
  migrationsDir,
  removeRecord,
  updateRecord,
  withActor,
} from "@hum/db";
import { parsePurchasePreview } from "@hum/session";
import { createPmsService, runPmSweep } from "../src/pms.ts";
import { sweepStockAlerts } from "../src/stock-replenishment.ts";
import { purchasePhoneData } from "./purchase-phone-data.ts";

test("upgrades an earlier work order without adding a requirement and replays the migration once", async (t) => {
  const migration = "0119_pm_unplaced_parts.sql";
  const previous = await mkdtemp(join(tmpdir(), "hum-before-pm-unplaced-"));
  t.after(() => rm(previous, { recursive: true, force: true }));
  const files = (await readdir(migrationsDir)).filter(
    (name) =>
      name.endsWith(".sql") &&
      // Today's first run also writes its first-week list.
      (name < migration || name === "0181_first_week.sql"),
  );
  await Promise.all(
    files.map((name) =>
      copyFile(join(migrationsDir, name), join(previous, name)),
    ),
  );
  const { h, fixture } = await purchasePhoneData(undefined, previous);
  t.after(() => h.close());
  const before = await h.pool.query(
    "SELECT id, title, version, planned_parts FROM work_order WHERE id=$1",
    [fixture.job.id],
  );
  assert.equal(before.rowCount, 1);
  await copyFile(join(migrationsDir, migration), join(previous, migration));
  assert.deepEqual(await migrate(h.pool, previous), [migration]);
  assert.deepEqual(await migrate(h.pool, previous), []);
  const after = await h.pool.query(
    "SELECT id, title, version, planned_parts, pm_unplaced_parts FROM work_order WHERE id=$1",
    [fixture.job.id],
  );
  assert.deepEqual(after.rows, [{ ...before.rows[0], pm_unplaced_parts: [] }]);
});

for (const withoutBin of [false, true]) {
  test(
    withoutBin
      ? "requires an eligible receiving bin for an unplaced PM need before recording one linked request"
      : "reviews a PM shortage with no stock target and submits one linked request",
    async (t) => {
      const { h, site, buyer, lead, outsider, fixture } =
        await purchasePhoneData();
      t.after(() => h.close());
      const planner = await h.person("Example PM Planner");
      const asset = await withActor(h.pool, h.admin, async (tx) => {
        await createRecord(tx, "site_member", {
          site_id: site.id,
          person_id: planner,
          roles: ["Planner"],
        });
        await updateRecord(tx, "part_bin", fixture.placement.id, {
          on_hand: 3,
          reserved: 0,
          on_order: 0,
        });
        if (withoutBin)
          await removeRecord(tx, "part_bin", fixture.placement.id);
        const location = await createRecord(tx, "location", {
          site_id: site.id,
          name: "Sample Pump Line",
        });
        return createRecord(tx, "asset", {
          site_id: site.id,
          location_id: location.id,
          name: "Sample Return Pump",
        });
      });
      const clock = new Date("2028-02-28T12:00:00Z");
      const pms = createPmsService(h.appPool, () => +clock);
      const pm = await pms.save(planner, site.id, null, {
        asset_id: asset.id,
        title: "Check the seal",
        interval_days: 10,
        start_on: "2028-02-20",
        lead_days: 4,
        parts: [{ part_id: fixture.part.id, quantity: withoutBin ? 2 : 5 }],
      });
      assert.ok(!("error" in pm), JSON.stringify(pm));
      await runPmSweep(h.appPool, clock);
      const {
        rows: [workOrder],
      } = await h.pool.query<{
        id: string;
        pm_unplaced_parts: { quantity: number }[];
      }>("SELECT id, pm_unplaced_parts FROM work_order WHERE pm_id=$1", [
        pm.pm.id,
      ]);
      assert.ok(workOrder);
      assert.equal(
        workOrder.pm_unplaced_parts[0]?.quantity,
        withoutBin ? 2 : undefined,
      );
      const root = `/api/sites/${site.id}/purchase-requests`;
      const post = async (path: string, body: object, person = buyer) =>
        h.app.request(path, {
          method: "POST",
          headers: {
            ...h.bearer((await h.signIn(person)).token),
            "content-type": "application/json",
          },
          body: JSON.stringify(body),
        });
      const source = { pm_work_order_id: workOrder.id };
      let placementId = fixture.placement.id;
      if (withoutBin) {
        const unavailable = {
          ...source,
          part_bin_id: placementId,
          part_vendor_id: fixture.first.id,
        };
        assert.equal((await post(`${root}/preview`, unavailable)).status, 404);
        const bin = await withActor(h.pool, h.admin, (tx) =>
          createRecord(tx, "storeroom_bin", {
            site_id: site.id,
            storeroom_id: fixture.room.id,
            name: "Receiving Shelf",
          }),
        );
        const place = `/api/sites/${site.id}/parts/${fixture.part.id}/bins`;
        assert.equal((await post(place, { bin_id: bin.id }, lead)).status, 403);
        assert.equal((await post(place, { bin_id: bin.id })).status, 201);
        const {
          rows: [created],
        } = await h.pool.query<{ id: string }>(
          "SELECT id FROM part_bin WHERE site_id=$1 AND part_id=$2 AND bin_id=$3 AND deleted_at IS NULL",
          [site.id, fixture.part.id, bin.id],
        );
        assert.ok(created);
        placementId = created.id;
      }
      const purchase = {
        part_bin_id: placementId,
        part_vendor_id: fixture.first.id,
      };
      const quoteBody = {
        ...purchase,
        ...source,
      };
      assert.equal(
        (await post(`${root}/preview`, quoteBody, lead)).status,
        403,
      );
      assert.equal(
        (await post(`${root}/preview`, quoteBody, outsider)).status,
        404,
      );
      async function quote() {
        const response = await post(`${root}/preview`, quoteBody);
        assert.equal(response.status, 200);
        return parsePurchasePreview(await response.json());
      }
      const reviewed = await quote();
      assert.equal(reviewed.replenishment?.suggestion.minimum, null);
      assert.equal(reviewed.replenishment?.suggestion.maximum, null);
      assert.equal(reviewed.replenishment?.units, 2);
      assert.equal(reviewed.terms?.stock_units, 12);
      assert.equal(reviewed.terms?.total_cost, "60.00");
      assert.ok(reviewed.replenishment?.review_token);

      const draft = {
        ...purchase,
        units: 2,
        replenishment: {
          ...source,
          review_token: reviewed.replenishment.review_token,
        },
      };
      const drafts = [randomUUID(), randomUUID()];
      const submit = (operation: string | undefined) =>
        post(root, { ...draft, operation_id: operation });
      const attempts = await Promise.all(drafts.map(submit));
      assert.deepEqual(
        attempts.map((response) => response.status).sort(),
        [201, 409],
      );
      const won = attempts.findIndex((response) => response.status === 201);
      const requestId = async (response: Response) =>
        ((await response.json()) as { request: { id: string } }).request.id;
      const winner = attempts[won];
      assert.ok(winner);
      const saved = await requestId(winner);
      // The need is covered now, and only the draft that covered it is answered.
      const repeats = await Promise.all([
        submit(drafts[won]),
        submit(drafts[won]),
      ]);
      for (const repeat of repeats) {
        assert.equal(repeat.status, 201);
        assert.equal(await requestId(repeat), saved);
      }
      assert.equal((await submit(drafts[1 - won])).status, 409);
      const { rows: jobs } = await h.pool.query(
        `SELECT j.work_order_id, j.units FROM purchase_request_job j
     JOIN purchase_request q ON q.id = j.request_id WHERE q.part_id = $1`,
        [fixture.part.id],
      );
      assert.deepEqual(jobs, [{ work_order_id: workOrder.id, units: "2" }]);
      const covered = await quote();
      assert.equal(covered.replenishment?.units, 0);
      assert.equal(covered.replenishment?.suggestion.matchingPending, 12);
      assert.equal(covered.replenishment?.review_token, null);
      assert.equal(covered.replenishment?.suggestion.jobShortages, 2);
      const targetPath = `/api/sites/${site.id}/parts/${fixture.part.id}/storerooms/${fixture.room.id}/stock-targets`;
      const targets = await h.app.request(targetPath, {
        method: "PUT",
        headers: {
          ...h.bearer((await h.signIn(buyer)).token),
          "content-type": "application/json",
        },
        body: JSON.stringify({ minimum: 6, maximum: 6, version: 0 }),
      });
      assert.equal(targets.status, 200);
      await sweepStockAlerts(h.appPool);
      const alert = await h.pool.query<{ id: string }>(
        "SELECT id FROM part_stock_alert WHERE site_id=$1 AND resolved_at IS NULL",
        [site.id],
      );
      assert.equal(alert.rows.length, 1);
      const restock = await post(`${root}/preview`, {
        ...purchase,
        alert_id: alert.rows[0]?.id,
      });
      assert.equal(restock.status, 200);
      const restocked = parsePurchasePreview(await restock.json());
      assert.equal(restocked.replenishment?.units, 0);
      assert.equal(
        restocked.replenishment?.suggestion.matching_request_id,
        covered.replenishment?.suggestion.matching_request_id,
      );
    },
  );
}
