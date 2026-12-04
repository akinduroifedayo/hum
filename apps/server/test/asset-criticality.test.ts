import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  createRecord,
  type RecordFields,
  updateRecord,
  withActor,
} from "@hum/db";
import {
  type AssetDetail,
  type CriticalityAnswers,
  parseAssetDetail,
  parseAssetsView,
  type Role,
} from "@hum/session";
import { commandAsset } from "../../mobile/src/assets/store.ts";
import { createApp } from "../src/app.ts";
import { createAssetTypesService } from "../src/asset-types.ts";
import { createAuditService } from "../src/audit.ts";
import { services, startSyncHarness } from "./sync-harness.ts";

const answers = (
  safety: number,
  production: number,
  quality: number,
  repairCost: number,
): CriticalityAnswers => ({ safety, production, quality, repairCost });

test("criticality starts from the parent or the type, is scored whole by the role table row, and lands in the audit trail", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const audit = createAuditService({ pool: h.appPool });
  const app = createApp({
    checkDatabase: async () => ({ version: "test" }),
    services: {
      ...services(h.appPool),
      assetTypes: createAssetTypesService({ pool: h.appPool }),
      audit,
    },
  });
  const people: Record<string, string> = {};
  for (const [name, role] of [
    ["Pat Planner", "Planner"],
    ["Sam Storekeeper", "Storekeeper"],
    ["Tia Technician", "Technician"],
    ["Dana Reyes", "Manager"],
  ] as const)
    people[role] = await h.person(name);
  const site = await h.createSite("Example Parts Plant", [], ["Viewer"]);
  await withActor(h.pool, h.admin, async (tx) => {
    for (const [role, person] of Object.entries(people))
      await createRecord(tx, "site_member", {
        site_id: site.id,
        person_id: person,
        roles: [role as Role],
      });
  });
  const line = await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "location", { site_id: site.id, name: "Line 3" }),
  );
  const types = await h.pool.query<{
    id: string;
    name: string;
    defaults: CriticalityAnswers;
  }>(
    "SELECT id, name, defaults FROM asset_type WHERE name IN ('Pump', 'Conveyor')",
  );
  const pump = types.rows.find((r) => r.name === "Pump");
  const conveyorType = types.rows.find((r) => r.name === "Conveyor");
  assert.ok(pump && conveyorType);

  const as = async (role: string) => {
    const { token } = await h.signIn(people[role] ?? "");
    return async (
      path: string,
      status: number,
      method = "GET",
      body?: unknown,
    ): Promise<unknown> => {
      const answer = await app.request(`http://hum.test${path}`, {
        method,
        headers: { "content-type": "application/json", ...h.bearer(token) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      assert.equal(answer.status, status, await answer.clone().text());
      return answer.json();
    };
  };
  const pat = await as("Planner");
  const sam = await as("Storekeeper");
  const tia = await as("Technician");
  const dana = await as("Manager");
  const detail = (body: unknown): AssetDetail => {
    assert.ok(body !== null && typeof body === "object" && "asset" in body);
    return parseAssetDetail(body.asset);
  };
  const add = async (
    name: string,
    parent: string | null,
    type: string | null,
    extra: Record<string, unknown> = {},
  ) =>
    detail(
      await pat(`/api/sites/${site.id}/assets`, 201, "POST", {
        id: randomUUID(),
        name,
        location_id: line.id,
        parent_id: parent,
        asset_type_id: type,
        field_values: {},
        ...extra,
      }),
    );

  const conveyor = await add("Main Conveyor C-3", null, conveyorType.id);
  assert.deepEqual(conveyor.criticality, conveyorType.defaults);
  assert.deepEqual(conveyor.criticality_source, {
    kind: "type",
    id: conveyorType.id,
    name: "Conveyor",
  });
  assert.deepEqual(conveyor.criticality_by, {});
  const motor = await add("Drive Motor M-304", conveyor.id, pump.id);
  assert.deepEqual(
    motor.criticality,
    conveyorType.defaults,
    "parent, not Pump",
  );
  assert.deepEqual(motor.criticality_source, {
    kind: "parent",
    id: conveyor.id,
    name: "Main Conveyor C-3",
  });
  const dryer = await add("Air Dryer AD-2", null, null);
  assert.equal(dryer.criticality, null);
  assert.equal(dryer.criticality_source, null);
  const filter = await add("Dryer Filter F-2", dryer.id, pump.id);
  assert.equal(filter.criticality, null, "an unscored parent, even when typed");
  assert.equal(filter.criticality_source?.kind, "parent");

  await pat(`/api/sites/${site.id}/assets`, 400, "POST", {
    name: "Vacuum Pump VP-3",
    location_id: line.id,
    parent_id: null,
    asset_type_id: null,
    field_values: {},
    criticality: answers(5, 5, 5, 5),
  });
  await pat(`/api/assets/${conveyor.id}`, 400, "PATCH", {
    criticality: answers(5, 5, 5, 5),
  });
  const retyped = detail(
    await pat(`/api/assets/${conveyor.id}`, 200, "PATCH", {
      asset_type_id: pump.id,
      field_values: {},
    }),
  );
  assert.deepEqual(retyped.criticality, conveyorType.defaults);
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "asset_type", conveyorType.id, {
      defaults: JSON.stringify(answers(1, 1, 1, 1)),
    }),
  );
  assert.deepEqual(
    detail(await pat(`/api/assets/${conveyor.id}`, 200)).criticality,
    conveyorType.defaults,
  );

  const patView = parseAssetsView(
    await pat(`/api/sites/${site.id}/assets`, 200),
  );
  assert.equal(patView.may_score, true);
  assert.deepEqual(
    patView.assets.find((a) => a.id === conveyor.id)?.criticality,
    conveyorType.defaults,
  );
  assert.equal(
    parseAssetsView(await sam(`/api/sites/${site.id}/assets`, 200)).may_score,
    false,
  );
  assert.equal(
    detail(await sam(`/api/assets/${conveyor.id}`, 200)).may_score,
    false,
  );
  const score = (from: CriticalityAnswers | null, to: CriticalityAnswers) => ({
    from,
    to,
  });
  const to = answers(2, 5, 2, 3);
  await sam(
    `/api/assets/${conveyor.id}/score`,
    403,
    "POST",
    score(retyped.criticality, to),
  );
  await tia(
    `/api/assets/${conveyor.id}/score`,
    403,
    "POST",
    score(retyped.criticality, to),
  );
  await pat(`/api/assets/${conveyor.id}/score`, 400, "POST", {
    from: retyped.criticality,
    to: { safety: 2, production: 5, quality: 2 },
  });

  const scored = detail(
    await pat(
      `/api/assets/${conveyor.id}/score`,
      200,
      "POST",
      score(retyped.criticality, to),
    ),
  );
  assert.deepEqual(scored.criticality, to);
  const changed = (Object.keys(to) as (keyof CriticalityAnswers)[]).filter(
    (q) => retyped.criticality?.[q] !== to[q],
  );
  assert.deepEqual(Object.keys(scored.criticality_by).sort(), changed.sort());
  for (const q of changed) {
    const by = scored.criticality_by[q];
    assert.equal(by?.person_id, people.Planner);
    assert.equal(by?.name, "Pat Planner");
    assert.ok(Number.isFinite(Date.parse(by?.changed_at ?? "")));
  }
  const again = detail(
    await pat(
      `/api/assets/${conveyor.id}/score`,
      200,
      "POST",
      score(retyped.criticality, to),
    ),
  );
  assert.equal(again.version, scored.version);
  assert.deepEqual(
    await dana(
      `/api/assets/${conveyor.id}/score`,
      409,
      "POST",
      score(retyped.criticality, answers(5, 5, 5, 5)),
    ),
    { error: "asset_criticality_changed" },
  );
  assert.deepEqual(
    detail(await pat(`/api/assets/${motor.id}`, 200)).criticality,
    conveyorType.defaults,
  );
  const first = detail(
    await dana(`/api/assets/${dryer.id}/score`, 200, "POST", score(null, to)),
  );
  assert.deepEqual(first.criticality, to);
  assert.equal(Object.keys(first.criticality_by).length, 4);

  const trail = await audit.page(people.Manager ?? "", site.id, {
    table: "asset",
    record: conveyor.id,
  });
  assert.ok(!("error" in trail));
  const entry = trail.entries.find((e) =>
    e.fields.some((f) => f.name === "Criticality"),
  );
  assert.ok(entry, "the score is in the trail");
  assert.equal(entry.actorName, "Pat Planner");
  assert.equal(entry.actorRole, "Planner");
  assert.deepEqual(entry.fields, [
    {
      name: "Criticality",
      before: `Crit B: Safety ${conveyorType.defaults.safety}, Production ${conveyorType.defaults.production}, Quality ${conveyorType.defaults.quality}, Repair cost ${conveyorType.defaults.repairCost}`,
      after: "Crit A: Safety 2, Production 5, Quality 2, Repair cost 3",
    },
  ]);

  await dana(`/api/assets/${filter.id}/retire`, 200, "POST", {
    reason: "Replaced",
    children: "move_up",
    child_ids: [],
  });
  const retired = detail(await dana(`/api/assets/${filter.id}`, 200));
  assert.equal(retired.may_score, false);
  assert.deepEqual(
    await dana(`/api/assets/${filter.id}/score`, 409, "POST", score(null, to)),
    { error: "asset_retired" },
  );
  await assert.rejects(
    withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "asset", filter.id, {
        criticality: JSON.stringify(to),
      }),
    ),
    /asset_retired/,
  );
  const direct = await withActor(h.pool, h.admin, (tx) =>
    createRecord<
      RecordFields & { criticality: unknown; criticality_source: unknown }
    >(tx, "asset", {
      site_id: site.id,
      location_id: line.id,
      parent_id: null,
      asset_type_id: pump.id,
      name: "Import Pump",
      criticality: JSON.stringify(answers(5, 5, 5, 5)),
      criticality_source: JSON.stringify({
        kind: "type",
        id: "x",
        name: "Forged",
      }),
    }),
  );
  assert.deepEqual(direct.criticality, pump.defaults);
  assert.deepEqual(direct.criticality_source, {
    kind: "type",
    id: pump.id,
    name: "Pump",
  });
  await assert.rejects(
    withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "asset", direct.id, {
        criticality_source: JSON.stringify(null),
      }),
    ),
    /asset_criticality_source_fixed/,
  );
  await assert.rejects(
    withActor(h.pool, h.admin, (tx) =>
      updateRecord(tx, "asset", direct.id, { criticality: null }),
    ),
    /asset_criticality_unscored/,
  );

  const phone = await h.device(people.Planner ?? "", "planner-phone");
  await phone.engine.syncUntilDrained();
  const phoneScore = answers(5, 1, 1, 1);
  assert.deepEqual(
    commandAsset(phone.store, site.id, motor.id, {
      kind: "score",
      from: conveyorType.defaults,
      to: phoneScore,
    }),
    { ok: true },
  );
  assert.deepEqual(
    commandAsset(phone.store, site.id, conveyor.id, {
      kind: "score",
      from: retyped.criticality,
      to: answers(1, 1, 1, 1),
    }),
    { ok: true },
    "queued on what the phone saw; the server judges it",
  );
  phone.store.update("asset", dryer.id, {
    criticality: Object.fromEntries(Object.entries(answers(1, 1, 1, 1))),
  });
  await phone.engine.syncUntilDrained().catch(() => {});
  const motorNow = detail(await pat(`/api/assets/${motor.id}`, 200));
  assert.deepEqual(motorNow.criticality, phoneScore);
  assert.equal(motorNow.criticality_by.safety?.name, "Pat Planner");
  assert.deepEqual(
    detail(await pat(`/api/assets/${conveyor.id}`, 200)).criticality,
    to,
    "the stale phone score didn't stomp the newer one",
  );
  const receipts = await h.pool.query<{
    record_id: string;
    response: { outcome: string; reason?: string; detail?: string };
  }>(
    "SELECT record_id, response FROM sync_change WHERE person_id = $1 ORDER BY created_at",
    [people.Planner],
  );
  const refusals = Object.fromEntries(
    receipts.rows.map((r) => [
      r.record_id,
      [r.response.outcome, r.response.reason, r.response.detail],
    ]),
  );
  assert.deepEqual(refusals[motor.id], ["applied", undefined, undefined]);
  assert.deepEqual(refusals[conveyor.id], [
    "refused",
    "invalid",
    "asset_criticality_changed",
  ]);
  assert.deepEqual(refusals[dryer.id], [
    "refused",
    "field_not_writable",
    "criticality",
  ]);
  assert.equal(
    phone.store.recordSyncState("asset", conveyor.id),
    "needs_review",
  );
});
