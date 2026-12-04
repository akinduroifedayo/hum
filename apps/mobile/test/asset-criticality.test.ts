import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import type { AssetType, CriticalityAnswers } from "@hum/session";
import { DeviceStore } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import { criticalityCopy } from "../src/assets/copy.ts";
import {
  draftOrigin,
  previewLine,
  setsLevelText,
  sourcesText,
  startLine,
} from "../src/assets/criticality.ts";
import { assetsOf, commandAsset, editAssets } from "../src/assets/store.ts";
import { assertNoBannedTerms, designMd } from "./glossary.ts";

const SITE = "6f1c2a52-0d0e-4b65-9a57-1f0d7c3b9a01";
const LINE = "7a2c2a52-0d0e-4b65-9a57-1f0d7c3b9a02";
const CONVEYOR = "8b3c2a52-0d0e-4b65-9a57-1f0d7c3b9a03";
const me = { person_id: "p-me", name: "Pat Planner" };

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

const answers = (
  safety: number,
  production: number,
  quality: number,
  repairCost: number,
): CriticalityAnswers => ({ safety, production, quality, repairCost });

const pump = {
  id: "t-pump",
  name: "Pump",
  defaults: answers(3, 4, 3, 3),
} as AssetType;

function openStore(conveyor: Record<string, unknown> = {}): DeviceStore {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hum-criticality-"));
  dirs.push(dir);
  const store = DeviceStore.open(
    nodeSqliteDriver(path.join(dir, "phone.sqlite")),
  );
  const sync = { version: 1, field_versions: {}, deleted_at: null };
  store.applyPull({
    sites: [SITE],
    pages: [
      {
        site_id: SITE,
        cursor: "c",
        more: false,
        rows: [
          {
            table: "location",
            row: {
              ...sync,
              id: LINE,
              site_id: SITE,
              parent_id: null,
              name: "Line 3",
              code: "LOC-0001",
            },
          },
          {
            table: "asset",
            row: {
              ...sync,
              id: CONVEYOR,
              site_id: SITE,
              location_id: LINE,
              parent_id: null,
              name: "Main Conveyor C-3",
              code: "AST-0300",
              state: "in_service",
              asset_type_id: null,
              field_values: {},
              criticality: Object.fromEntries(
                Object.entries(answers(2, 5, 2, 3)),
              ),
              criticality_source: {
                kind: "type",
                id: "t-conveyor",
                name: "Conveyor",
              },
              criticality_by: {},
              ...conveyor,
            },
          },
        ],
      },
    ],
  });
  return store;
}

const conveyorOf = (store: DeviceStore) =>
  assetsOf(store, SITE, { types: [pump], me }).find((a) => a.id === CONVEYOR);

const add = (
  store: DeviceStore,
  name: string,
  parent: string | null,
  type: string | null,
) => {
  const made = editAssets(store, SITE, {
    kind: "add",
    input: {
      name,
      location_id: LINE,
      parent_id: parent,
      asset_type_id: type,
      make: null,
      model: null,
      serial_number: null,
      installed_on: null,
      field_values: {},
    },
  });
  assert.ok(made.ok);
  const node = assetsOf(store, SITE, { types: [pump], me }).find(
    (a) => a.id === made.id,
  );
  assert.ok(node);
  return node;
};

describe("criticality on the phone", () => {
  it("previews a new asset's start before upload: a child from its parent even when typed, a root from its type", () => {
    const store = openStore();
    const child = add(store, "Drive Motor M-304", CONVEYOR, pump.id);
    assert.deepEqual(child.criticality, answers(2, 5, 2, 3));
    assert.deepEqual(child.criticality_source, {
      kind: "parent",
      id: CONVEYOR,
      name: "Main Conveyor C-3",
    });
    const grandchild = add(store, "Coupling", child.id, null);
    assert.deepEqual(grandchild.criticality, answers(2, 5, 2, 3));
    assert.equal(grandchild.criticality_source?.name, "Drive Motor M-304");
    const root = add(store, "Vacuum Pump VP-3", null, pump.id);
    assert.deepEqual(root.criticality, answers(3, 4, 3, 3));
    assert.equal(root.criticality_source?.kind, "type");
    const bare = add(store, "Air Dryer AD-2", null, null);
    assert.equal(bare.criticality, null);
    assert.equal(bare.criticality_source, null);
    const sent = store.outbox().map((e) => Object.keys(e.change.fields));
    for (const fields of sent)
      assert.ok(!fields.some((f) => f.startsWith("criticality")));
  });

  it("uses the parent's queued score only for children created after that score", () => {
    const store = openStore();
    const first = add(store, "Drive Motor M-304", CONVEYOR, pump.id);
    const original = answers(2, 5, 2, 3);
    const next = answers(4, 4, 3, 2);
    assert.deepEqual(
      commandAsset(store, SITE, CONVEYOR, {
        kind: "score",
        from: original,
        to: next,
      }),
      { ok: true },
    );
    const second = add(store, "Drive Motor M-305", CONVEYOR, pump.id);
    assert.deepEqual(
      assetsOf(store, SITE, { types: [pump], me }).find(
        (asset) => asset.id === first.id,
      )?.criticality,
      original,
    );
    assert.deepEqual(second.criticality, next);
    const chosen = answers(2, 2, 2, 2);
    assert.deepEqual(
      commandAsset(store, SITE, second.id, {
        kind: "score",
        from: next,
        to: chosen,
      }),
      { ok: true },
    );
    assert.deepEqual(
      assetsOf(store, SITE, { types: [pump], me }).find(
        (asset) => asset.id === second.id,
      )?.criticality,
      chosen,
    );
    store.close();
  });

  it("a child of an unscored typed parent starts unscored from the parent", () => {
    const store = openStore({ criticality: null, criticality_source: null });
    const child = add(store, "Drive Motor M-304", CONVEYOR, pump.id);
    assert.equal(child.criticality, null);
    assert.equal(child.criticality_source?.kind, "parent");
  });

  it("queues a score with no signal, shows it at once with the person on each changed answer", () => {
    const store = openStore();
    const queued = commandAsset(store, SITE, CONVEYOR, {
      kind: "score",
      from: answers(2, 5, 2, 3),
      to: answers(4, 5, 2, 1),
    });
    assert.deepEqual(queued, { ok: true });
    const shown = conveyorOf(store);
    assert.deepEqual(shown?.criticality, answers(4, 5, 2, 1));
    assert.deepEqual(Object.keys(shown?.criticality_by ?? {}).sort(), [
      "repairCost",
      "safety",
    ]);
    assert.equal(shown?.criticality_by.safety?.name, "Pat Planner");
    assert.equal(shown?.sync, "saved_on_device");
    const [entry] = store.outbox();
    assert.equal(entry?.change.op, "command");
    assert.equal(entry?.change.fields.kind, "score");
  });

  it("a score made on old answers isn't shown, and a Retired asset can't be scored", () => {
    const store = openStore();
    commandAsset(store, SITE, CONVEYOR, {
      kind: "score",
      from: answers(1, 1, 1, 1),
      to: answers(5, 5, 5, 5),
    });
    assert.deepEqual(conveyorOf(store)?.criticality, answers(2, 5, 2, 3));

    const retired = openStore({ state: "retired" });
    assert.deepEqual(
      commandAsset(retired, SITE, CONVEYOR, {
        kind: "score",
        from: answers(2, 5, 2, 3),
        to: answers(5, 5, 5, 5),
      }),
      { ok: false, problem: "asset_retired" },
    );
  });

  it("says where each answer came from, in the approved words", () => {
    const store = openStore({
      criticality_by: { safety: { person_id: "x", name: "Dana Reyes" } },
    });
    const conveyor = conveyorOf(store);
    assert.ok(conveyor);
    assert.equal(
      setsLevelText(conveyor.criticality),
      "Production 5 sets the level",
    );
    assert.equal(
      sourcesText(conveyor),
      "Changed by Dana Reyes · Conveyor default",
    );
    assert.equal(
      startLine("Main Conveyor C-3", conveyor.criticality_source),
      "Main Conveyor C-3 has no parent asset, so its answers start from the Conveyor type’s defaults.",
    );
    assert.equal(
      startLine("Drive Motor M-304", {
        kind: "parent",
        id: CONVEYOR,
        name: "Main Conveyor C-3",
      }),
      "Drive Motor M-304 is a child asset of Main Conveyor C-3, so its answers start from Main Conveyor C-3’s answers. Change any that differ.",
    );
    assert.equal(
      draftOrigin(conveyor, { quality: 4 }, "quality", "Pat Planner"),
      "Changed by Pat Planner",
    );
    assert.equal(
      draftOrigin(conveyor, { quality: 2 }, "quality", "Pat Planner"),
      "Conveyor default",
    );
    assert.equal(previewLine(null), criticalityCopy.previewNone);
    const { unscoredBody, ...rest } = criticalityCopy;
    assert.ok(designMd.includes(unscoredBody("<name>")));
    assertNoBannedTerms(
      Object.values(rest).map((v) =>
        typeof v === "function"
          ? (v as (...a: string[]) => string)("X", "Y")
          : v,
      ),
    );
  });
});
