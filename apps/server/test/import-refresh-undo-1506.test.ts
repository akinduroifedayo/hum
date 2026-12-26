import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { createRecord, updateRecord, withActor } from "@hum/db";
import type { Pool, PoolClient } from "pg";
import { applyAssetCommand } from "../src/assets.ts";
import { decideRefresh, type RefreshRecord } from "../src/import-refresh.ts";
import {
  planRefreshUndo,
  type RefreshBefore,
  refreshBefore,
} from "../src/import-refresh-undo.ts";
import { lockCreated, planUndo, type UndoPlan } from "../src/import-undo.ts";
import { createImportsService } from "../src/imports.ts";
import { ImportModel, type Row } from "./import-model.ts";
import { startSyncHarness } from "./sync-harness.ts";

const site_id = "Forge";
const epoch = "original";
const batch = { id: "batch", site_id, epoch, undo_first: null, undone: null };
const row = (
  sourceId: string,
  title = sourceId,
  attributes: Row["attributes"] = { kind: "asset", retired: false },
  links?: number[],
): Row => ({
  sourceId,
  details: { title, note: "" },
  attributes,
  links,
});

function snapshot(model: ImportModel) {
  return model.all().map((r) => ({
    ...r.attributes,
    id: String(r.id),
    site_id,
    source_ids: [r.sourceId],
    values: {
      title: r.details.title,
      description: r.details.note,
      links: r.links.map(String),
    },
    editedBy: r.edit?.by ?? null,
    undone: r.undone,
  }));
}

function load(model: ImportModel, rows: Row[]) {
  const records = snapshot(model);
  const plan = decideRefresh(
    site_id,
    rows.map((r) => ({
      source_id: r.sourceId,
      kind: r.attributes.kind,
      values: {
        title: r.details.title,
        description: r.details.note,
        links: r.links?.map(String),
      },
    })),
    records,
  );
  const result = model.load("Atlas", true, rows, "Rey");
  assert.equal(result.kind, "imported");
  assert.deepEqual(
    plan.outcomes.map((o) => o.kind),
    result.outcomes.map((o) => o.kind),
  );
  const before: RefreshBefore[] = [];
  for (const decision of plan.outcomes) {
    if (decision.kind !== "refreshed") continue;
    const record = records.find((r) => r.id === decision.id);
    assert.ok(record);
    before.push(refreshBefore(decision, record));
  }
  return {
    ...batch,
    id: String(result.batch),
    before,
    created: result.outcomes.flatMap((o) =>
      o.kind === "new" ? [String(o.id)] : [],
    ),
  };
}

// Stand in for #1478's initial dispositions for kinds not yet importable together.
function createdPlan(
  remove: string[],
  keep: UndoPlan["keep"] = new Map(),
): UndoPlan {
  return {
    remove,
    keep,
    undo: {
      state: "ready",
      digest: "",
      removed: remove.length,
      kept: { retired: keep.size, linked: 0 },
    },
  };
}

async function compare(
  model: ImportModel,
  change: ReturnType<typeof load>,
  movements: { id: string; part: string }[] = [],
) {
  const records = snapshot(model);
  const retired = records.filter(
    (r) => change.created.includes(r.id) && r.kind === "asset" && r.retired,
  );
  const keep = new Map(retired.map((r) => [r.id, "retired"] as const));
  const plan = await planRefreshUndo(
    change,
    { epoch, records, movements },
    async () =>
      createdPlan(
        change.created.filter((id) => !keep.has(id)),
        keep,
      ),
  );
  const expected = model.undo(Number(change.id), "Rey");
  if (expected.kind === "blocked") {
    assert.equal(plan.state, "blocked");
    assert.deepEqual(
      [
        ...plan.linked.map(Number),
        ...plan.movements.map((m) => ({
          kind: "stock movement",
          id: Number(m.id),
          part: Number(m.part),
        })),
      ],
      expected.dependents,
    );
    assert.ok(!("restore" in plan));
    assert.deepEqual(snapshot(model), records);
    return;
  }
  assert.equal(expected.kind, "undone");
  assert.equal(plan.state, "ready");
  assert.deepEqual(
    {
      kind: "undone",
      removed: plan.remove.map(Number),
      kept: [...plan.keep.keys()].map(Number),
      edited: plan.edited.map(Number),
      people: plan.people.map(Number),
      restored: plan.restore.map((r) => Number(r.id)),
    },
    expected,
  );
  const after = records
    .filter((r) => !plan.remove.includes(r.id))
    .map((r) => {
      const patch = plan.restore.find((p) => p.id === r.id);
      if (!patch) return plan.keep.has(r.id) ? { ...r, undone: true } : r;
      return {
        ...r,
        editedBy: patch.editedBy,
        undone: patch.undone,
        values: { ...r.values, ...patch.values },
      };
    });
  assert.deepEqual(after, snapshot(model));
}

test("two successive refreshes unwind newest first, including edits later reverted", async () => {
  for (let seed = 1; seed <= 32; seed++) {
    let state = seed;
    const choose = () => {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      return state >>> 29;
    };
    const model = new ImportModel();
    const original = Array.from({ length: 10 }, (_, i) => row(String(i)));
    load(model, original);
    const refresh = () =>
      original.flatMap((r) =>
        choose() ? [row(r.sourceId, String(choose()))] : [],
      );
    const first = load(model, [...refresh(), row("new"), row("")]);
    const second = load(model, [...refresh(), row("new", "changed")]);
    const latest = { id: second.id, number: 3 };
    assert.equal(model.undo(Number(first.id), "Rey").kind, "out of order");
    assert.deepEqual(
      await planRefreshUndo(
        { ...first, undo_first: latest },
        { epoch, records: [] },
        async () => assert.fail(),
      ),
      { state: "later", first: latest },
    );
    for (const r of model.all())
      if (choose() < 3) {
        model.edit(r.id, "person", { title: "Edited" });
        if (choose() < 4) model.edit(r.id, "agent", { title: r.details.title });
      }
    await compare(model, second);
    await compare(model, first);
  }
});

test("only the edited pump still links to the new bay, in either row order", async () => {
  for (const reverse of [false, true]) {
    const model = new ImportModel();
    load(model, [row("pump"), row("fan")]);
    const moved = [
      row("pump", "Pump", undefined, [3]),
      row("fan", "Fan", undefined, [3]),
    ];
    const change = load(model, [
      row("bay", "Bay", { kind: "location" }),
      ...(reverse ? moved.reverse() : moved),
    ]);
    model.edit(1, "person", { title: "North pump" });
    await compare(model, change);
    model.edit(1, "person", {}, undefined, []);
    await compare(model, change);
    assert.equal(model.get(1).details.title, "North pump");
    assert.deepEqual(model.get(2).links, []);
  }
});

test("cancelled work, retired assets and underlying locations survive, then revival unwinds", async () => {
  const model = new ImportModel();
  const rows = [
    row("bay", "Bay", { kind: "location" }),
    row("frame", "Frame", undefined, [1]),
    row("pump", "Pump", undefined, [2]),
    row("job", "Fix", { kind: "work order", cancelled: false }, [3]),
    row("tech", "Rey", { kind: "person", access: "Not invited" }),
    row("spare"),
  ];
  const change = load(model, rows);
  model.edit(3, "person", {}, { kind: "asset", retired: true });
  model.edit(4, "person", {}, { kind: "work order", cancelled: true });
  model.edit(5, "person", {}, { kind: "person", access: "Invited" });
  await compare(model, change);
  await compare(model, load(model, rows.slice(0, 4)));
});

test("a later link to a hidden asset blocks, a same-batch link does not", async () => {
  const model = new ImportModel();
  const change = load(model, [
    row("frame"),
    row("pump", "Pump", undefined, [1]),
    row("child", "Child", undefined, [2]),
  ]);
  model.edit(2, "person", {}, { kind: "asset", retired: true });
  const later = model.add("Other", row("outside", "Gauge", undefined, [1]));
  await compare(model, change);
  model.edit(later, "person", {}, undefined, []);
  await compare(model, change);
});

test("a PM enabled then disabled stays edited", async () => {
  const model = new ImportModel();
  const attributes = { kind: "PM", switchedOn: false } as const;
  load(model, [row("check", "Inspect", attributes)]);
  const change = load(model, [row("check", "Inspect weekly", attributes)]);
  model.edit(1, "person", {}, { kind: "PM", switchedOn: true });
  model.edit(1, "person", {}, attributes);
  await compare(model, change);
});

test("removing a part requires known movement history", async () => {
  const model = new ImportModel();
  const change = load(model, [
    row("seal", "Seal", { kind: "part", quantity: 1, cost: 2 }),
  ]);
  const live = { epoch, records: snapshot(model) };
  const created = async () => createdPlan(change.created);
  assert.deepEqual(await planRefreshUndo(change, live, created), {
    state: "unavailable",
  });

  const empty = await planRefreshUndo(
    change,
    { ...live, movements: [] },
    created,
  );
  assert.equal(empty.state, "ready");
  assert.deepEqual(empty.remove, ["1"]);

  const movements = [{ id: "receipt", part: "1" }];
  const attached = await planRefreshUndo(
    change,
    { ...live, movements },
    created,
  );
  assert.equal(attached.state, "blocked");
  assert.deepEqual(attached.movements, movements);
});

test("stock movements block removal but leave refreshed stock and cost alone", async () => {
  const model = new ImportModel();
  const part = { kind: "part", quantity: 1, cost: 2 } as const;
  load(model, [row("seal", "Seal", part)]);
  const change = load(model, [
    row("seal", "Seal B", part),
    row("belt", "Belt", part),
  ]);
  model.stockMovement(1, 20, 30);
  await compare(model, change);
  const next = load(model, [row("clip", "Clip", part)]);
  const id = model.stockMovement(3, 10, 4);
  await compare(model, next, [{ id: String(id), part: "3" }]);
});

test("a restored install or missing target cannot receive an inverse; blanks survive storage", async () => {
  const values = {
    name: "",
    serial_number: null,
    quantity: 8,
    cost: 10,
    switchedOn: true,
  };
  const record = {
    id: "a",
    kind: "asset",
    source_ids: ["a"],
    site_id,
    values,
    editedBy: null,
    undone: false,
  };
  const [decision] = decideRefresh(
    site_id,
    [
      {
        kind: "asset",
        source_id: "a",
        values: { name: "New", serial_number: "123", make: "Blue" },
      },
    ],
    [record],
  ).outcomes;
  assert.ok(decision?.kind === "refreshed");
  const before = refreshBefore(decision, record);
  assert.deepEqual(JSON.parse(JSON.stringify(before)), {
    id: "a",
    kind: "asset",
    values: { name: "", serial_number: null },
    unset: ["make"],
    editedBy: null,
    undone: false,
  });
  for (const live of [
    { epoch: "restored", records: [record] },
    { epoch, records: [] },
  ]) {
    assert.deepEqual(
      await planRefreshUndo({ ...batch, before: [before] }, live, async () =>
        assert.fail(),
      ),
      { state: "unavailable" },
    );
  }
});

test("PostgreSQL checks the surviving links under the import locks and ignores move history", async (t) => {
  const h = await startSyncHarness();
  t.after(() => h.close());
  const site = (await h.createSite("Copper Hill", [])).id;
  const imports = createImportsService(h);
  const make = (table: string, values: Record<string, string>) =>
    withActor(
      h.pool,
      h.admin,
      async (tx) =>
        (await createRecord(tx, table, { site_id: site, ...values })).id,
    );
  const yard = await make("location", { name: "Yard" });
  const pump = await make("asset", { name: "Pump", location_id: yard });
  const fan = await make("asset", { name: "Fan", location_id: yard });
  const file = {
    file_name: "places.csv",
    file: Buffer.from("ID,Name\nB,Bay").toString("base64"),
    mapping: { kind: "location", identify: 0, columns: [null, "name"] },
  };
  const preview = await imports.preview(site, file);
  assert.ok("digest" in preview);
  const report = await imports.run(h.admin, site, {
    ...file,
    id: randomUUID(),
    digest: preview.digest,
  });
  assert.ok("outcomes" in report);
  const bay = report.outcomes[0]?.record_id;
  assert.ok(bay);
  const move = (id: string, from: string, to: string) =>
    withActor(h.pool, h.admin, async (tx) => {
      const result = await applyAssetCommand(tx, h.admin, id, {
        kind: "move",
        from: { location_id: from, parent_id: null },
        to: { location_id: to, parent_id: null },
      });
      assert.ok("row" in result);
    });
  const records = async (db: Pool | PoolClient = h.pool) =>
    (
      await db.query<RefreshRecord<string>>(
        `SELECT id,site_id,'asset' as kind,ARRAY[id::text] AS source_ids,
    jsonb_build_object('name',name,'location',location_id) AS values,
    CASE WHEN field_versions ? 'name' THEN updated_by END AS "editedBy",false AS undone
    FROM asset WHERE id=ANY($1) ORDER BY id`,
        [[pump, fan]],
      )
    ).rows;
  const original = await records();
  const decisions = decideRefresh(
    site,
    original.map((r) => ({
      source_id: r.id,
      kind: r.kind,
      values: { location: bay },
    })),
    original,
  );
  const before = original.map((r, i) => {
    const decision = decisions.outcomes[i];
    assert.ok(decision?.kind === "refreshed");
    return refreshBefore(decision, r);
  });
  await move(pump, yard, bay);
  await move(fan, yard, bay);
  await withActor(h.pool, h.admin, (tx) =>
    updateRecord(tx, "asset", pump, { name: "North pump" }),
  );
  const plan = async () =>
    withActor(h.pool, h.admin, async (tx) => {
      await lockCreated(tx, site, report.id);
      const current = await records(tx.client);
      return planRefreshUndo(
        { ...report, site_id: site, epoch, before },
        {
          epoch,
          records: [
            ...current,
            {
              id: bay,
              kind: "location",
              site_id: site,
              source_ids: ["B"],
              values: {},
              editedBy: null,
              undone: false,
            },
          ],
        },
        async (id, restore) => {
          await tx.client.query("SAVEPOINT projection");
          for (const patch of restore) {
            const restored = await updateRecord(tx, "asset", patch.id, {
              location_id: patch.values.location,
            });
            assert.equal(restored.field_versions.location_id, restored.version);
            assert.ok(restored.version > 2);
          }
          const projected = await planUndo(tx.client, site, id);
          await tx.client.query("ROLLBACK TO projection");
          return projected;
        },
      );
    });
  const moved = await records();
  const blocked = await plan();
  assert.equal(blocked.state, "blocked");
  assert.deepEqual(
    blocked.dependents.flatMap((d) => d.records.map((r) => r.id)),
    [pump],
  );
  assert.deepEqual(await records(), moved);
  await move(pump, bay, yard);
  const retry = await plan();
  assert.equal(retry.state, "ready");
  assert.deepEqual(retry.edited, [pump]);
  assert.deepEqual(retry.remove, [bay]);
  assert.deepEqual(
    retry.restore.map((r) => [r.id, r.values]),
    [[fan, { location: yard }]],
  );
  assert.deepEqual((await records()).find((r) => r.id === pump)?.values, {
    name: "North pump",
    location: yard,
  });
});
