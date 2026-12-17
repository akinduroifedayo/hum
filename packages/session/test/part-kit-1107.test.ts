import assert from "node:assert/strict";
import test from "node:test";
import {
  type KitRequest,
  parsePartKit,
  partKitClient,
} from "../src/part-kit-client.ts";
import {
  kitCommand,
  mayWorkOnKit,
  PartKitEditor,
  partKitView,
  pickDraft,
  readyDraft,
} from "../src/part-kit-view.ts";
import {
  isReady,
  readinessWithPartsStock,
  startReadiness,
} from "../src/work-order-readiness.ts";
import { workOrderOf } from "../src/work-orders.ts";
import {
  fixturePick,
  kitFixture,
  kitScope,
  pickedKit,
} from "./part-kit-fixture.ts";
import { id, reservationFixture } from "./reservation-fixture.ts";

test("pick validation respects server precision, confirmed holds, UTF-16 and case", () => {
  const kit = kitFixture();
  const draft = pickDraft(kit, id(4));
  assert.equal(draft.kind, "pick");
  assert.equal(draft.spot, "Bay A");
  for (const input of [
    "",
    "0",
    "-1",
    "NaN",
    "Infinity",
    "0.1111",
    "1.001",
    "100000000000",
    "0x1",
  ]) {
    draft.quantity = input;
    assert.equal(
      kitCommand(draft, kit, () => id(9)),
      null,
      input,
    );
  }
  draft.quantity = "0,125";
  draft.spot = `  ${"🧰".repeat(60)}  `;
  assert.deepEqual(
    kitCommand(draft, kit, () => id(9)),
    {
      ...fixturePick,
      quantity: 0.125,
      staging_spot: "🧰".repeat(60),
    },
  );
  for (const invalid of [" ", "Bay\0 A", "🧰".repeat(60) + "x"]) {
    draft.spot = invalid;
    assert.equal(
      kitCommand(draft, kit, () => id(9)),
      null,
    );
  }
  draft.spot = " bay A ";
  assert.deepEqual(
    kitCommand(draft, kit, () => id(8)),
    {
      ...fixturePick,
      pick_id: id(8),
      quantity: 0.125,
    },
  );
  assert.equal(
    kitCommand(draft, pickedKit(), () => id(9)),
    null,
  );
});

test("split kit keeps its separate locations and needs a newly entered final spot", () => {
  const kit = pickedKit();
  const view = partKitView(kit, reservationFixture().source.catalog);
  assert.equal(view?.split, true);
  assert.deepEqual(
    view.spots.map(({ spot, text }) => [spot, text]),
    [
      ["Bay A", "Bay A · 1 ea"],
      ["bay A", "bay A · 1 ea"],
    ],
  );
  assert.deepEqual(
    view.placements[0]?.rows.map(({ picked, held }) => [picked, held]),
    [[2, 0]],
  );
  const draft = readyDraft(kit);
  assert.equal(draft.spot, "");
  assert.equal(
    kitCommand(draft, kit, () => id(9)),
    null,
  );
  draft.spot = " Bench 4 ";
  assert.deepEqual(
    kitCommand(draft, kit, () => id(9)),
    { kind: "mark_part_kit_ready", staging_spot: "Bench 4" },
  );
  const shared = { ...kit, staging_spot: "Bay A" };
  assert.deepEqual(
    kitCommand(readyDraft(shared), shared, () => id(9)),
    { kind: "mark_part_kit_ready" },
  );
  for (const blocked of [
    { ...kit, reservations: [] },
    { ...kit, non_stock_pending: true },
    kitFixture(),
    {
      ...kit,
      reservations: [{ ...kit.reservations[0]!, shortage: 1, picked: 1 }],
    },
  ])
    assert.equal(
      kitCommand(draft, blocked, () => id(9)),
      null,
    );
});

test("reads reject cross-order picks and preserve canonical readiness from Hum", () => {
  const kit = pickedKit();
  assert.throws(() => parsePartKit({ ...kit, work_order_id: id(3) }, id(1)));
  assert.throws(() =>
    parsePartKit(
      { ...kit, picks: [{ ...kit.picks[0], work_order_id: id(3) }] },
      id(1),
    ),
  );
  assert.throws(() =>
    parsePartKit({ ...kit, picks: [kit.picks[0], kit.picks[0]] }, id(1)),
  );
  const readiness = readinessWithPartsStock(kit.readiness, true);
  const { order } = reservationFixture();
  const wireOrder = {
    ...order,
    location_id: id(3),
    work_type: "corrective",
    status_since: "2026-12-17T20:00:00.000Z",
    urgency: "normal",
    priority: 2,
    target_from: "2026-12-17T20:00:00.000Z",
    finish_by: "2026-12-18T20:00:00.000Z",
    created_by: id(6),
    created_at: "2026-12-17T20:00:00.000Z",
    version: 3,
    readiness,
  };
  const parsed = workOrderOf(wireOrder);
  assert.ok(parsed);
  assert.deepEqual(
    parsed.readiness.map((check) => check.met),
    [true, false],
  );
  assert.equal(isReady(parsed.readiness), false);
  assert.equal(startReadiness(parsed.readiness).kind, "blocked");
});

test("replay checks Hum first and resends the original actor's identical request", async () => {
  const calls: Parameters<KitRequest>[2][] = [];
  const api = partKitClient(async (_path, _signal, body) => {
    calls.push(body);
    if (!body) return { value: kitFixture() };
    return calls.length === 1
      ? { error: "unreachable" }
      : { value: pickedKit() };
  });
  assert.equal(
    await api.submit(kitScope, fixturePick, fixturePick.staging_spot),
    "uncertain",
  );
  assert.equal(
    await api.submit(kitScope, fixturePick, fixturePick.staging_spot),
    "uncertain",
  );
  assert.equal(api.pending({ ...kitScope, viewerId: id(8) }), undefined);
  assert.equal(await api.reconcile(kitScope), "retry");
  assert.equal(
    await api.submit(
      kitScope,
      { ...fixturePick, quantity: 0.25, pick_id: id(8) },
      fixturePick.staging_spot,
    ),
    "saved",
  );
  const { kind: _, ...body } = fixturePick;
  assert.deepEqual(calls, [body, undefined, body]);
});

test("a colliding ID is reconciled and rejected if its author or intent differs", async () => {
  const api = partKitClient(async (_path, _signal, body) => ({
    ...(body
      ? { error: "id_taken" as const }
      : {
          value: {
            ...pickedKit(),
            picks: pickedKit().picks.map((pick) => ({
              ...pick,
              picked_by: id(8),
            })),
          },
        }),
  }));
  assert.equal(
    await api.submit(kitScope, fixturePick, fixturePick.staging_spot),
    "collision",
  );
  assert.equal(api.pending(kitScope), undefined);
});

test("refusals require a fresh revision, retain input and keep access scoped", async () => {
  const kit = pickedKit();
  kit.staging_spot = "Bay A";
  const api = partKitClient(async () => ({
    error: "part_kit_staging_spot_required",
  }));
  const host = reservationFixture();
  let refreshed = 0;
  host.source = {
    ...host.source,
    viewerId: kitScope.viewerId,
    kit: { api, result: { kit } },
    refresh: () => {
      refreshed++;
    },
  };
  const editor = new PartKitEditor(readyDraft(kit));
  assert.equal(await editor.submit(host, kit), undefined);
  assert.equal(editor.outcome, "consolidate");
  assert.equal(refreshed, 1);
  editor.draft.spot = " Bay B ";
  assert.equal(editor.canSubmit(host, kit), false);
  host.source.revision = "fresh";
  assert.equal(editor.canSubmit(host, kit), true);
  host.order.status = "closed";
  assert.equal(mayWorkOnKit(host), false);
  host.order.status = "planned";
  host.may = (action) => action !== "readSiteRecords";
  assert.equal(mayWorkOnKit(host), false);
});

test("a new client resumes a saved pick intent under the original actor", async () => {
  const memory = new Map<string, string>();
  const journal = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  };
  const first = partKitClient(async () => ({ error: "unreachable" }), journal);
  assert.equal(
    await first.submit(kitScope, fixturePick, fixturePick.staging_spot),
    "uncertain",
  );
  assert.equal(memory.size, 1);
  let writes = 0;
  const restarted = partKitClient(async (_path, _signal, body) => {
    if (body) writes++;
    return { value: pickedKit() };
  }, journal);
  assert.equal(restarted.pending({ ...kitScope, viewerId: id(8) }), undefined);
  assert.equal(restarted.pending(kitScope)?.phase, "check");
  assert.equal(await restarted.reconcile(kitScope), "saved");
  assert.equal(writes, 0);
  assert.equal(memory.size, 0);
});

test("empty ready requests only confirm the shared spot that was reviewed", async () => {
  const kit = { ...pickedKit(), staging_spot: "Bay A" };
  const api = partKitClient(async (_path, _signal, body) => {
    if (body) {
      assert.deepEqual(body, {});
      return { error: "unreachable" };
    }
    return { value: { ...kit, staging_spot: null } };
  });
  assert.equal(
    await api.submit(kitScope, { kind: "mark_part_kit_ready" }, "Bay A"),
    "uncertain",
  );
  assert.equal(await api.reconcile(kitScope), "stale");
  assert.equal(api.pending(kitScope), undefined);
});

test("different parts in the same physical bin share a location", () => {
  const host = reservationFixture();
  const kit = kitFixture();
  const [part] = host.source.catalog;
  const room = part?.storerooms[0];
  const bin = room?.bins[0];
  assert.ok(part && room && bin);
  const [line] = kit.reservations;
  assert.ok(line);
  kit.reservations.push({ ...line, id: id(8), part_bin_id: id(9) });
  const view = partKitView(kit, [
    part,
    {
      ...part,
      id: id(3),
      name: "Seal",
      storerooms: [{ ...room, bins: [{ ...bin, id: id(9) }] }],
    },
  ]);
  assert.equal(view?.placements.length, 1);
  assert.equal(view.placements[0]?.rows.length, 2);
});

test("permission and access refusals hide writes; shortages and locks demand new facts", async () => {
  for (const [error, expected] of [
    ["role_refused", "denied"],
    ["not_found", "unavailable"],
    ["part_reservation_unpicked_quantity", "stale"],
    ["part_kit_incomplete", "stale"],
    ["work_order_locked", "locked"],
    ["bad_request", "invalid"],
  ] as const) {
    const api = partKitClient(async () => ({ error }));
    assert.equal(
      await api.submit(kitScope, fixturePick, fixturePick.staging_spot),
      expected,
    );
    assert.equal(api.pending(kitScope), undefined);
  }
});
