import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type TestContext, test } from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import { freshDatabase } from "@hum/db/testing";
import { pseudo } from "@hum/i18n";
import { forReader } from "@hum/i18n/server";
import { recordText } from "@hum/i18n/session";
import {
  type AuditPage,
  type CloseOutSetting,
  closeOutOf,
  DEFAULT_CLOSE_OUT_RULES,
  DEFAULT_HOLD_REASONS,
  DEFAULT_PICK_LISTS,
  type HoldReason,
  parseCloseOutSetting,
  parseHoldReasons,
  workOrderEventOf,
  workOrderHoldOf,
} from "@hum/session";
import { migrate, migrationsDir } from "../../../packages/db/src/migrate.ts";
import {
  addStopPermission,
  dropStopPermission,
} from "./before-stop-permission.ts";
import { startSyncHarness } from "./sync-harness.ts";

// A reason as the app before 0046 stored it: four keys, no icon (#356).
const legacyReason = ({ key, name, retired_at, retired_by }: HoldReason) => ({
  key,
  name,
  retired_at,
  retired_by,
});

function legacyMigrationDirectory(
  t: TestContext,
  withGuestAuth = false,
): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-before-record-keys-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const file of fs.readdirSync(migrationsDir)) {
    // This audit test runs the current server against historical label data.
    // Install its unrelated auth schema without running the migrations under test.
    if (
      file < "0046" ||
      (withGuestAuth && file === "0052_contractor_guests.sql")
    )
      fs.copyFileSync(path.join(migrationsDir, file), path.join(dir, file));
  }
  return dir;
}

test("upgrade preserves legacy records byte-for-byte for rollback and translates only proven machine values", async (t) => {
  const db = await freshDatabase(legacyMigrationDirectory(t));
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
    const reasons = DEFAULT_HOLD_REASONS.map(legacyReason);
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
    // The names before #372 stay seeded, so lists and holds that kept one
    // stay keyed; the current defaults are seeded beside them.
    ...[
      ["machine_access", "Machine access"],
      ["vendor", "Vendor"],
      ["approval", "Approval"],
      ["information", "Information"],
    ].map(([key, name]) => ["hold", "hold", key, name]),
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
  // 0245 gives each its own default (#1725). Every field there was is untouched.
  const added: Record<string, object> = {
    site_closeout_setting: { components: [] },
    work_order_closeout: { component: null },
  };
  assert.deepEqual(
    (await legacy()).rows,
    before.map(({ table_name, row }) => ({
      table_name,
      row: { ...row, ...added[table_name] },
    })),
  );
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

test("hold reasons seed DESIGN.md's names; lists and holds that kept the old names keep them and their keys (#372)", async (t) => {
  const db = await freshDatabase();
  t.after(() => db.close());
  const legacyNames: Record<string, string> = {
    machine_access: "Machine access",
    vendor: "Vendor",
    approval: "Approval",
    information: "Information",
  };
  const { fresh, kept } = await withActor(
    db.pool,
    "sample-admin",
    async (tx) => {
      const org = await createRecord(tx, "organisation", {
        name: "Example Works",
      });
      const site = async (name: string, code: string) => {
        const s = await createRecord(tx, "site", {
          organisation_id: org.id,
          name,
          code,
          time_zone: "UTC",
          currency: "USD",
        });
        const hall = await createRecord(tx, "location", {
          site_id: s.id,
          name: "West Hall",
        });
        const order = await createRecord(tx, "work_order", {
          site_id: s.id,
          location_id: hall.id,
          title: "Inspect pump",
          work_type: "breakdown",
          status: "approved",
          urgency: "high",
          priority: 1,
          target_from: new Date(),
          finish_by: new Date(Date.now() + 3_600_000),
        });
        return { site: s, order };
      };
      const hold = (at: { site: { id: string }; order: { id: string } }) =>
        createRecord(tx, "work_order_hold", {
          site_id: at.site.id,
          work_order_id: at.order.id,
          reason_key: "vendor",
          reason: "",
          from_status: "approved",
          held_by_name: "",
          started_at: new Date(),
        });
      const fresh = await site("West Plant", "WP");
      const kept = await site("East Plant", "EP");
      // A list saved with the names shipped before #372.
      await createRecord(tx, "site_hold_reasons", {
        site_id: kept.site.id,
        reasons: JSON.stringify(
          DEFAULT_HOLD_REASONS.map((r) => ({
            ...r,
            name: legacyNames[r.key] ?? r.name,
          })),
        ),
      });
      await hold(fresh);
      await hold(kept);
      return { fresh: fresh.site.id, kept: kept.site.id };
    },
  );

  const defaults = (
    await db.pool.query("SELECT hum_default_hold_reasons() AS r")
  ).rows[0].r as { key: string; name: string }[];
  assert.deepEqual(
    defaults.map((r) => r.name),
    [
      "Waiting for parts",
      "Waiting for machine access",
      "Waiting for vendor",
      "Waiting for approval",
      "Waiting for information",
    ],
  );
  assert.deepEqual(
    defaults.map((r) => [r.key, r.name]),
    DEFAULT_HOLD_REASONS.map((r) => [r.key, r.name]),
  );

  const holds = (
    await db.pool.query(
      "SELECT site_id, reason, reason_message_key FROM work_order_hold",
    )
  ).rows;
  const holdAt = (site: string) => holds.find((h) => h.site_id === site);
  assert.equal(holdAt(fresh)?.reason, "Waiting for vendor");
  assert.equal(
    recordText(holdAt(fresh)?.reason_message_key, ""),
    "Waiting for vendor",
  );
  assert.equal(holdAt(kept)?.reason, "Vendor");
  assert.equal(recordText(holdAt(kept)?.reason_message_key, ""), "Vendor");

  const row = (
    await db.pool.query(
      "SELECT name_keys FROM site_hold_reasons WHERE site_id = $1",
      [kept],
    )
  ).rows[0];
  for (const [key, name] of Object.entries(legacyNames))
    assert.equal(recordText(row.name_keys[key], ""), name);
  const history = (
    await db.pool.query(
      "SELECT hum_historical_name_keys(true, $1, 'infinity') AS k",
      [kept],
    )
  ).rows[0].k;
  assert.deepEqual(history, row.name_keys);
});

test("historical settings audit shows actual edits and uses each revision's starter keys", async (t) => {
  const migrationDirectory = legacyMigrationDirectory(t, true);
  await addStopPermission(migrationDirectory);
  const h = await startSyncHarness({ migrationDirectory });
  t.after(() => h.close());
  const site = await h.createSite("West Plant", []);
  const { token } = await h.signIn(h.admin);

  const { holds, closeout } = await withActor(h.pool, h.admin, async (tx) => {
    const reasons = DEFAULT_HOLD_REASONS.map((reason) => ({
      ...legacyReason(reason),
      name: reason.key === "vendor" ? "Outside service" : reason.name,
    }));
    const holds = await createRecord(tx, "site_hold_reasons", {
      site_id: site.id,
      reasons: JSON.stringify(reasons),
    });
    const lists = JSON.parse(
      JSON.stringify(DEFAULT_PICK_LISTS),
    ) as typeof DEFAULT_PICK_LISTS;
    const problem = lists.breakdown.problem[0];
    assert.ok(problem);
    problem.name = "Motor won't start";
    const closeout = await createRecord(tx, "site_closeout_setting", {
      site_id: site.id,
      rules: JSON.stringify(DEFAULT_CLOSE_OUT_RULES),
      lists: JSON.stringify(lists),
    });

    const parts = reasons.find((reason) => reason.key === "parts");
    assert.ok(parts);
    const save = () =>
      updateRecord(tx, "site_hold_reasons", holds.id, {
        reasons: JSON.stringify(reasons),
      });
    parts.retired_at = new Date().toISOString();
    parts.retired_by = h.admin;
    await save();
    parts.retired_at = null;
    parts.retired_by = null;
    await save();
    parts.name = "Custom delivery";
    await save();
    parts.name = "Waiting for parts";
    await save();
    return { holds, closeout };
  });

  const snapshots = async () =>
    (
      await h.pool.query(
        "SELECT id, before_value, after_value FROM audit_entry WHERE record_id = ANY($1::uuid[]) ORDER BY id",
        [[holds.id, closeout.id]],
      )
    ).rows;
  const before = await snapshots();
  await dropStopPermission(h.pool);
  await migrate(h.pool);
  assert.deepEqual(await snapshots(), before);

  const fields = async (record: string) => {
    const response = await forReader("pseudo", () =>
      h.app.request(`/api/sites/${site.id}/audit?record=${record}`, {
        headers: h.bearer(token),
      }),
    );
    assert.equal(response.status, 200);
    const page = (await response.json()) as AuditPage;
    return page.entries
      .reverse()
      .map((entry) => entry.fields.map(({ before, after }) => [before, after]));
  };
  const parts = pseudo("Waiting for parts");
  const retired = pseudo("{name} (retired)").replace("{name}", parts);
  assert.deepEqual(await fields(holds.id), [
    [[pseudo("Waiting for vendor"), "Outside service"]],
    [[parts, retired]],
    [[retired, parts]],
    [[parts, "Custom delivery"]],
    [["Custom delivery", "Waiting for parts"]],
  ]);
  assert.deepEqual(await fields(closeout.id), [
    [[pseudo("Not running"), "Motor won't start"]],
  ]);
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
        pseudo("Waiting for approval"),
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
    pseudo("Waiting for approval"),
  );
});

test("first close-out settings save keeps untouched starter names translatable", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const site = await h.createSite("West Plant", []);
  const { token } = await h.signIn(h.admin);
  const route = `/api/sites/${site.id}/close-out-settings`;
  const headers = h.bearer(token);
  const read = async (locale: "en" | "pseudo") => {
    const response = await forReader(locale, () =>
      h.app.request(route, { headers }),
    );
    assert.equal(response.status, 200);
    return (await response.json()) as CloseOutSetting;
  };
  const defaults = await read("pseudo");
  assert.equal(defaults.version, 0);
  assert.deepEqual(defaults.rules, DEFAULT_CLOSE_OUT_RULES);
  assert.equal(defaults.lists.breakdown.problem[1]?.name, pseudo("Leaking"));

  const response = await forReader("pseudo", () =>
    h.app.request(route, {
      method: "PUT",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({
        version: defaults.version,
        rules: defaults.rules,
        lists: Object.fromEntries(
          Object.entries(defaults.lists).map(([type, lists]) => [
            type,
            Object.fromEntries(
              Object.entries(lists).map(([field, entries]) => [
                field,
                entries.map(({ key, name, retired_at }) => ({
                  key,
                  name:
                    type === "breakdown" &&
                    field === "problem" &&
                    key === "not_running"
                      ? "Check guard"
                      : name,
                  retired: retired_at !== null,
                })),
              ]),
            ),
          ]),
        ),
      }),
    }),
  );
  assert.equal(response.status, 200, await response.text());
  const english = await read("en");
  const translated = await read("pseudo");
  assert.equal(english.version, 1);
  assert.equal(english.lists.breakdown.problem[0]?.name, "Check guard");
  assert.equal(translated.lists.breakdown.problem[0]?.name, "Check guard");
  assert.equal(english.lists.breakdown.problem[1]?.name, "Leaking");
  assert.equal(translated.lists.breakdown.problem[1]?.name, pseudo("Leaking"));
});
