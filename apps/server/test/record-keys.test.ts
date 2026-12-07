import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { freshDatabase } from "@hum/db/testing";
import { pseudo } from "@hum/i18n";
import { forReader } from "@hum/i18n/server";
import { recordText } from "@hum/i18n/session";
import {
  closeOutOf,
  DEFAULT_CLOSE_OUT_RULES,
  DEFAULT_HOLD_REASONS,
  DEFAULT_PICK_LISTS,
  parseCloseOutSetting,
  parseHoldReasons,
  workOrderEventOf,
  workOrderHoldOf,
} from "@hum/session";
import { migrate, migrationsDir } from "../../../packages/db/src/migrate.ts";
import { startSyncHarness } from "./sync-harness.ts";

test("upgrade preserves legacy records byte-for-byte for rollback and translates only proven machine values", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-before-record-keys-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const file of fs.readdirSync(migrationsDir)) {
    if (file < "0046")
      fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
  }
  const db = await freshDatabase(dir);
  t.after(() => db.close());
  const actor = "sample-admin";
  const fixture = await withActor(db.pool, actor, async (tx) => {
    const org = await createRecord(tx, "organisation", {
      name: "Example Works",
    });
    const site = await createRecord(tx, "site", {
      organisation_id: org.id,
      name: "West Plant",
      code: "WP",
      time_zone: "UTC",
      currency: "USD",
    });
    const hall = await createRecord(tx, "location", {
      site_id: site.id,
      name: "West Hall",
    });
    const order = await createRecord(tx, "work_order", {
      site_id: site.id,
      location_id: hall.id,
      title: "Inspect pump",
      work_type: "breakdown",
      status: "approved",
      urgency: "high",
      priority: 1,
      target_from: new Date(),
      finish_by: new Date(Date.now() + 3_600_000),
    });
    const lists = JSON.parse(
      JSON.stringify(DEFAULT_PICK_LISTS),
    ) as typeof DEFAULT_PICK_LISTS;
    const setting = await createRecord(tx, "site_closeout_setting", {
      site_id: site.id,
      rules: JSON.stringify(DEFAULT_CLOSE_OUT_RULES),
      lists: JSON.stringify(lists),
    });
    const reasons = DEFAULT_HOLD_REASONS.map((r) => ({ ...r }));
    const custom = { ...reasons[0], key: "r-custom", name: "Custom" };
    const holds = await createRecord(tx, "site_hold_reasons", {
      site_id: site.id,
      reasons: JSON.stringify([...reasons, custom]),
    });
    const hold = await createRecord(tx, "work_order_hold", {
      site_id: site.id,
      work_order_id: order.id,
      reason_key: "parts",
      reason: "",
      from_status: "approved",
      held_by_name: "",
      started_at: new Date(),
    });
    await createRecord(tx, "work_order_closeout", {
      id: order.id,
      site_id: site.id,
      problem: JSON.stringify({ key: "leaking", text: "Leaking" }),
      cause: JSON.stringify({ key: "other", text: "Wear" }),
    });
    const leak = lists.breakdown.problem.find((v) => v.key === "leaking");
    assert.ok(leak);
    leak.name = "Custom leak";
    await updateRecord(tx, "site_closeout_setting", setting.id, {
      lists: JSON.stringify(lists),
    });
    leak.name = "Leaking";
    await updateRecord(tx, "site_closeout_setting", setting.id, {
      lists: JSON.stringify(lists),
    });
    const approval = reasons.find((v) => v.key === "approval");
    assert.ok(approval);
    approval.name = "Permission";
    await updateRecord(tx, "site_hold_reasons", holds.id, {
      reasons: JSON.stringify([...reasons, custom]),
    });
    approval.name = "Approval";
    custom.name = "Waiting for parts";
    // Retired custom labels may have the same spelling as a live starter.
    await updateRecord(tx, "site_hold_reasons", holds.id, {
      reasons: JSON.stringify([
        ...reasons,
        { ...custom, retired_at: new Date().toISOString(), retired_by: actor },
      ]),
    });
    await tx.client.query(
      "INSERT INTO work_order_event(site_id,work_order_id,kind,from_status,to_status,actor_name,reason) VALUES ($1,$2,'reopened','closed','in_progress','Sample Admin','Late offline entry')",
      [site.id, order.id],
    );
    return { site, order, hold };
  });
  await withActor(db.pool, "system:auto-close", (tx) =>
    tx.client.query(
      "INSERT INTO work_order_event(site_id,work_order_id,kind,from_status,to_status,actor_name,reason) VALUES ($1,$2,'closed','complete','closed','Hum','Closed automatically')",
      [fixture.site.id, fixture.order.id],
    ),
  );
  const legacy = () =>
    db.pool.query(`SELECT table_name, doc - ARRAY['name_keys','reason_message_key','pick_message_keys'] AS row FROM (
      SELECT 'site_hold_reasons' AS table_name, to_jsonb(r) AS doc FROM site_hold_reasons r
      UNION ALL SELECT 'site_closeout_setting', to_jsonb(r) FROM site_closeout_setting r
      UNION ALL SELECT 'work_order_event', to_jsonb(r) FROM work_order_event r
      UNION ALL SELECT 'work_order_hold', to_jsonb(r) FROM work_order_hold r
      UNION ALL SELECT 'work_order_closeout', to_jsonb(r) FROM work_order_closeout r
    ) old ORDER BY table_name, doc->>'id'`);
  const before = (await legacy()).rows;
  await migrate(db.pool);
  const seeds = (await db.pool.query("SELECT * FROM hum_starter_messages()"))
    .rows;
  const expected = [
    ...DEFAULT_HOLD_REASONS.map(({ key, name }) => ["hold", "hold", key, name]),
    ...Object.entries(DEFAULT_PICK_LISTS).flatMap(([kind, lists]) =>
      Object.entries(lists).flatMap(([field, entries]) =>
        entries.map(({ key, name }) => [kind, field, key, name]),
      ),
    ),
  ];
  assert.deepEqual(
    seeds
      .map(({ kind, field, entry, original }) => [kind, field, entry, original])
      .sort(),
    expected.sort(),
  );
  for (const seed of seeds)
    assert.equal(recordText(seed.message, ""), seed.original);
  assert.deepEqual((await legacy()).rows, before);
  await forReader("pseudo", async () => {
    const setting = parseCloseOutSetting(
      (await db.pool.query("SELECT * FROM site_closeout_setting")).rows[0],
    );
    assert.equal(
      setting?.lists.breakdown.problem.find((e) => e.key === "leaking")?.name,
      "Leaking",
    );
    const reasons = parseHoldReasons(
      (await db.pool.query("SELECT * FROM site_hold_reasons")).rows[0],
    )?.reasons;
    assert.equal(
      reasons?.find((e) => e.key === "parts")?.name,
      pseudo("Waiting for parts"),
    );
    assert.equal(reasons?.find((e) => e.key === "approval")?.name, "Approval");
    assert.equal(
      reasons?.find((e) => e.key === "r-custom")?.name,
      "Waiting for parts",
    );
    const hold = workOrderHoldOf(
      (await db.pool.query("SELECT * FROM work_order_hold")).rows[0],
    );
    assert.equal(hold?.reason, pseudo("Waiting for parts"));
    const picks = closeOutOf(
      (await db.pool.query("SELECT * FROM work_order_closeout")).rows[0],
    );
    assert.equal(picks?.problem?.text, pseudo("Leaking"));
    assert.equal(picks?.cause?.text, "Wear");
    const events = (
      await db.pool.query("SELECT * FROM work_order_event")
    ).rows.map(workOrderEventOf);
    assert.equal(
      events.find((e) => e?.kind === "closed")?.reason,
      pseudo("Closed automatically"),
    );
    assert.equal(
      events.find((e) => e?.kind === "reopened")?.reason,
      "Late offline entry",
    );
  });
});

test("an Admin can save translated defaults, rename one and rename it back, while a phone retains keys", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const site = await h.createSite("West Plant", []);
  const phone = await h.device(h.admin, "admin-phone");
  const route = `/api/sites/${site.id}/hold-reasons`;
  const get = async () => {
    const response = await h.app.request(route, {
      headers: h.bearer(phone.token),
    });
    assert.equal(response.status, 200);
    const read = parseHoldReasons(await response.json());
    assert.ok(read);
    return read;
  };
  await forReader("pseudo", async () => {
    for (const edited of [null, "Custom parts", "Waiting for parts"]) {
      const { reasons, version } = await get();
      assert.equal(
        reasons.find((r) => r.key === "approval")?.name,
        pseudo("Approval"),
      );
      const response = await h.app.request(route, {
        method: "PUT",
        headers: {
          ...h.bearer(phone.token),
          "content-type": "application/json",
        },
        body: JSON.stringify({
          version,
          reasons: reasons.map((r) => ({
            key: r.key,
            name:
              r.key === "vendor"
                ? "Vendor"
                : r.key === "parts" && edited !== null
                  ? edited
                  : r.name,
            retired: false,
          })),
        }),
      });
      assert.equal(response.status, 200, await response.text());
    }
    assert.equal(
      (await get()).reasons.find((r) => r.key === "vendor")?.name,
      "Vendor",
    );
    assert.equal(
      (await get()).reasons.find((r) => r.key === "parts")?.name,
      "Waiting for parts",
    );
  });
  await phone.engine.syncUntilDrained();
  const offline = phone.store
    .records("site_hold_reasons")
    .find((r) => r.site_id === site.id);
  assert.ok(offline);
  const words = forReader(
    "pseudo",
    () => parseHoldReasons(offline.data)?.reasons,
  );
  assert.equal(
    words?.find((r) => r.key === "parts")?.name,
    "Waiting for parts",
  );
  assert.equal(
    words?.find((r) => r.key === "approval")?.name,
    pseudo("Approval"),
  );
});
